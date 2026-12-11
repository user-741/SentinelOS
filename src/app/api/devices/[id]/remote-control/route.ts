import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";
import { rateLimit } from "@/lib/rate-limit";
import { signalDevices } from "@/lib/job-signal";
import { bannerName, PASS_VALID_MS, signPass } from "@/lib/remote-token";

type Ctx = { params: Promise<{ id: string }> };
const body = z.object({ reason: z.string().trim().min(3).max(300) }).strict();

/**
 * Starts remote control of a Windows PC: queues the signed session command with a one-time pass
 * for the PC, and returns the viewer's own pass for the desktop app's relay. Every start is audited.
 */
export const POST = handler(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const user = await requirePermission("remote:connect");
  if (!rateLimit(`remote-start:${user.id}`, 10, 10 * 60_000).ok) throw new HttpError(429, "Too many sessions started. Wait a few minutes.");
  const id = idSchema.parse((await ctx.params).id);
  const { reason } = await parseJson(req, body);
  const secret = process.env.SENTINEL_REMOTE_SECRET;
  const port = Number(process.env.SENTINEL_REMOTE_VIEWER_PORT);
  if (!secret || !port) throw new HttpError(409, "Remote control works in the SentinelOS desktop app.");
  const [device, template] = await Promise.all([
    prisma.device.findUnique({ where: { id }, select: { hostname: true, platform: true, lastSeenAt: true, heartbeatIntervalSec: true, credential: { select: { revokedAt: true } } } }),
    prisma.commandTemplate.findUnique({ where: { key: "remote-control-session" } }),
  ]);
  if (!device) throw new HttpError(404, "Device not found");
  if (device.platform !== "windows") throw new HttpError(422, "Remote control is for Windows PCs for now.");
  if (!device.credential || device.credential.revokedAt) throw new HttpError(409, "This device has no active agent.");
  if (!template || !template.isEnabled) throw new HttpError(409, "Remote control isn't available. Restart SentinelOS to finish updating.");
  const silentMs = Date.now() - (device.lastSeenAt?.getTime() ?? 0);
  if (silentMs > Math.max(5 * 60_000, device.heartbeatIntervalSec * 3000)) throw new HttpError(409, "This PC is offline, so its screen can't be shared.");
  const busy = await prisma.commandExecution.count({ where: { deviceId: id, templateId: template.id, status: { in: ["QUEUED", "RUNNING"] } } });
  if (busy) throw new HttpError(409, "A remote-control session is already starting or running on this PC.");

  const session = randomUUID();
  const expires = Date.now() + PASS_VALID_MS;
  const agentPass = signPass(secret, { s: session, d: id, r: "agent", e: expires });
  const viewerPass = signPass(secret, { s: session, d: id, r: "viewer", e: expires });
  const job = await prisma.commandExecution.create({
    data: { templateId: template.id, deviceId: id, requestedById: user.id, parameters: { Token: agentPass, Technician: bannerName(user.name) } },
  });
  signalDevices([id]);
  // The PC's pass is kept out of the audit log; it only works once, for five minutes.
  await audit({ actor: user, action: "remote.control.start", targetType: "Device", targetId: id, deviceId: id, success: true, ipAddress: await clientIp(), details: { hostname: device.hostname, reason, session, job: job.id } });
  return NextResponse.json({ session, job: job.id, viewerUrl: `ws://127.0.0.1:${port}/remote/viewer?token=${encodeURIComponent(viewerPass)}` }, { status: 201, headers: { "cache-control": "no-store" } });
});

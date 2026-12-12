import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";
import { rdpFile, rdpFileName, rdpState } from "@/lib/rdp";
import { localNetworks } from "@/lib/local-networks";
import { randomUUID } from "node:crypto";
import { signalDevices } from "@/lib/job-signal";
import { PASS_VALID_MS, signPass } from "@/lib/remote-token";

/**
 * Starts a Remote Desktop connection: records it, then returns a .rdp file that opens Windows'
 * Remote Desktop Connection. The technician signs in with an account on that PC.
 *
 * With address "sentinelos" (the desktop app), the connection goes through SentinelOS instead of the
 * network: the PC connects out to the console, directly or through the relay, so it works on any
 * network with nothing opened to it. The PC only passes bytes to its own Remote Desktop service.
 */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const user = await requirePermission("remote:connect");
  const id = idSchema.parse((await ctx.params).id);
  const { reason, address } = await parseJson(req, z.object({ reason: z.string().trim().min(3, "Say why you're connecting (for the audit log)").max(300), address: z.string().max(253).optional() }).strict());
  const d = await prisma.device.findUnique({ where: { id }, select: { id: true, hostname: true, osName: true, ipAddress: true, posture: true, addresses: true, vpnName: true, lastSeenFrom: true, platform: true } });
  if (!d) throw new HttpError(404, "Device not found");
  const s = rdpState(d, localNetworks());
  if (!s.available) throw new HttpError(409, s.reason);
  if (!s.enabled) throw new HttpError(409, "Remote Desktop is off on this PC. Turn it on first.");
  if (address === "sentinelos") return throughSentinel(user, d, s.port, reason);
  if (!s.address) throw new HttpError(409, "This PC hasn't reported an IP address yet.");
  // Only an address the PC itself reported, never one typed in.
  const target = address ?? s.address;
  if (!s.choices.some((c) => c.address === target)) throw new HttpError(422, "Choose one of the PC's addresses");
  const now = new Date();
  const session = await prisma.remoteSession.create({
    data: { deviceId: id, technicianId: user.id, status: "ACTIVE", mode: "CONTROL", reason, startedAt: now, expiresAt: new Date(now.getTime() + 8 * 3_600_000) },
  });
  await audit({ actor: user, action: "remote.connect", targetType: "RemoteSession", targetId: session.id, deviceId: id, success: true, ipAddress: await clientIp(), details: { hostname: d.hostname, address: target, port: s.port, reason } });
  return new Response(rdpFile(target, s.port), {
    status: 200,
    headers: { "content-type": "application/x-rdp", "content-disposition": `attachment; filename="${rdpFileName(d.hostname)}"`, "cache-control": "no-store" },
  });
});

async function throughSentinel(user: Awaited<ReturnType<typeof requirePermission>>, d: { id: string; hostname: string }, rdpPort: number, reason: string) {
  const secret = process.env.SENTINEL_REMOTE_SECRET;
  const viewerPort = Number(process.env.SENTINEL_REMOTE_VIEWER_PORT);
  if (!secret || !viewerPort) throw new HttpError(409, "Remote Desktop through SentinelOS works in the SentinelOS desktop app.");
  const [device, template] = await Promise.all([
    prisma.device.findUnique({ where: { id: d.id }, select: { lastSeenAt: true, heartbeatIntervalSec: true, credential: { select: { revokedAt: true } } } }),
    prisma.commandTemplate.findUnique({ where: { key: "remote-desktop-session" } }),
  ]);
  if (!device?.credential || device.credential.revokedAt) throw new HttpError(409, "This device has no active agent.");
  if (!template || !template.isEnabled) throw new HttpError(409, "Remote Desktop through SentinelOS isn't available. Restart SentinelOS to finish updating.");
  if (Date.now() - (device.lastSeenAt?.getTime() ?? 0) > Math.max(5 * 60_000, device.heartbeatIntervalSec * 3000)) throw new HttpError(409, "This PC is offline.");
  const busy = await prisma.commandExecution.count({ where: { deviceId: d.id, templateId: template.id, status: { in: ["QUEUED", "RUNNING"] } } });
  if (busy) throw new HttpError(409, "A Remote Desktop session is already starting or running on this PC.");

  const sessionId = randomUUID();
  const expires = Date.now() + PASS_VALID_MS;
  const localPass = signPass(secret, { s: sessionId, d: d.id, r: "fwd-local", e: expires });
  const agentPass = signPass(secret, { s: sessionId, d: d.id, r: "fwd-agent", e: expires });
  // The desktop app opens a port on this computer that leads only to this session.
  const opened = await fetch(`http://127.0.0.1:${viewerPort}/remote/forward?token=${encodeURIComponent(localPass)}`, { method: "POST" }).catch(() => null);
  const port = opened?.ok ? Number(((await opened.json()) as { port?: number }).port) : 0;
  if (!port) throw new HttpError(503, "SentinelOS couldn't open Remote Desktop on this computer. Try again.");
  const job = await prisma.commandExecution.create({ data: { templateId: template.id, deviceId: d.id, requestedById: user.id, parameters: { Token: agentPass, Port: String(rdpPort) } } });
  signalDevices([d.id]);
  const now = new Date();
  const session = await prisma.remoteSession.create({
    data: { deviceId: d.id, technicianId: user.id, status: "ACTIVE", mode: "CONTROL", reason, startedAt: now, expiresAt: new Date(now.getTime() + 3_600_000) },
  });
  await audit({ actor: user, action: "remote.connect", targetType: "RemoteSession", targetId: session.id, deviceId: d.id, success: true, ipAddress: await clientIp(), details: { hostname: d.hostname, address: "through SentinelOS", port: rdpPort, reason, job: job.id } });
  return new Response(rdpFile("127.0.0.1", port, { tunnel: true }), {
    status: 200,
    headers: { "content-type": "application/x-rdp", "content-disposition": `attachment; filename="${rdpFileName(d.hostname)}"`, "cache-control": "no-store" },
  });
}

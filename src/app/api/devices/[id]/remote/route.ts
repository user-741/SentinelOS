import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";
import { rdpFile, rdpFileName, rdpState } from "@/lib/rdp";
import { localNetworks } from "@/lib/local-networks";

/**
 * Starts a Remote Desktop connection: records it, then returns a .rdp file that opens Windows'
 * Remote Desktop Connection. The technician signs in with an account on that PC.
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

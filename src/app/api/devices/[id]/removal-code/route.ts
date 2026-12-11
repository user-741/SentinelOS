import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handler, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";
import { readRemovalCode } from "@/lib/agent-protection";
import { rateLimit } from "@/lib/rate-limit";

type Ctx = { params: Promise<{ id: string }> };

/** Shows the PC's removal code to an administrator. Every view is in the audit log. */
export const GET = handler(async (_req: Request, ctx: Ctx) => {
  const user = await requirePermission("devices:delete");
  if (!rateLimit(`removal-code:${user.id}`, 20, 60 * 60_000).ok) throw new HttpError(429, "Too many requests. Try again later.");
  const id = idSchema.parse((await ctx.params).id);
  const device = await prisma.device.findUnique({ where: { id }, select: { hostname: true, removalCode: true } });
  if (!device) throw new HttpError(404, "Device not found");
  const code = readRemovalCode(device.removalCode);
  if (!code) throw new HttpError(404, "This PC doesn't have a removal code yet. It gets one at its next check-in while agent protection is on.");
  await audit({ actor: user, action: "device.removal-code.view", targetType: "Device", targetId: id, deviceId: id, success: true, ipAddress: await clientIp(), details: { hostname: device.hostname } });
  return NextResponse.json({ code }, { headers: { "cache-control": "no-store" } });
});

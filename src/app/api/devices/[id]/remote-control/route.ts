import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handler, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";
import { decryptSecret } from "@/lib/auth/totp";
import { rateLimit } from "@/lib/rate-limit";

type Ctx = { params: Promise<{ id: string }> };

/** The PC's RustDesk ID and password, to connect with RustDesk. Every view is in the audit log. */
export const GET = handler(async (_req: Request, ctx: Ctx) => {
  const user = await requirePermission("remote:connect");
  if (!rateLimit(`remote-control:${user.id}`, 30, 60 * 60_000).ok) throw new HttpError(429, "Too many requests. Try again later.");
  const id = idSchema.parse((await ctx.params).id);
  const d = await prisma.device.findUnique({ where: { id }, select: { hostname: true, rustdeskId: true, rustdeskPassword: true } });
  if (!d) throw new HttpError(404, "Device not found");
  if (!d.rustdeskId || !d.rustdeskPassword) throw new HttpError(404, "Remote control isn't set up on this PC yet.");
  let password: string | null = null;
  try {
    password = decryptSecret(d.rustdeskPassword);
  } catch {
    password = null;
  }
  if (!password) throw new HttpError(409, "The saved password can't be read on this computer. Run Set up remote control again to make a new one.");
  await audit({ actor: user, action: "remote.control", targetType: "Device", targetId: id, deviceId: id, success: true, ipAddress: await clientIp(), details: { hostname: d.hostname, rustdeskId: d.rustdeskId } });
  return NextResponse.json({ id: d.rustdeskId, password }, { headers: { "cache-control": "no-store" } });
});

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { hashPassword, validatePasswordStrength, verifyPassword } from "@/lib/auth/password";
import { clientIp, getCurrentUser } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { passwordChangeSchema } from "@/lib/validation";

export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const me = await getCurrentUser();
  if (!me) throw new HttpError(401, "Not signed in");
  if (!rateLimit(`pwchange:${me.id}`, 5, 15 * 60_000).ok) throw new HttpError(429, "Too many attempts. Try again later.");
  const { currentPassword, newPassword } = await parseJson(req, passwordChangeSchema);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id } });
  const ip = await clientIp();
  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    await audit({ actor: me, action: "account.password.change", success: false, ipAddress: ip, details: { reason: "bad_current_password" } });
    throw new HttpError(400, "Current password is incorrect");
  }
  const weak = validatePasswordStrength(newPassword);
  if (weak) throw new HttpError(422, weak);
  if (currentPassword === newPassword) throw new HttpError(422, "New password must be different");
  await prisma.user.update({ where: { id: me.id }, data: { passwordHash: await hashPassword(newPassword) } });
  // Sign out every other session.
  await prisma.session.deleteMany({ where: { userId: me.id, id: { not: me.sessionId } } });
  await audit({ actor: me, action: "account.password.change", success: true, ipAddress: ip });
  return NextResponse.json({ ok: true });
});

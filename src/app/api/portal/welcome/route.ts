import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { hashPassword, validatePasswordStrength } from "@/lib/auth/password";
import { clientIp, createSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { hashInvite } from "@/lib/portal";

/** An employee uses their invite link to choose a password and is signed in to the portal. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const ip = (await clientIp()) ?? "unknown";
  if (!rateLimit(`portal:welcome:${ip}`, 20, 15 * 60_000).ok) throw new HttpError(429, "Too many attempts. Try again later.");
  const { token, password } = await parseJson(req, z.object({ token: z.string().min(20).max(100), password: z.string().min(1).max(128) }).strict());
  const invite = await prisma.portalInvite.findUnique({ where: { tokenHash: hashInvite(token) }, include: { employee: true } });
  if (!invite || invite.usedAt || invite.expiresAt < new Date() || !invite.employee.isActive) throw new HttpError(410, "This link has expired or was already used. Ask IT for a new one.");
  const weak = validatePasswordStrength(password);
  if (weak) throw new HttpError(422, weak);
  const role = await prisma.role.findUniqueOrThrow({ where: { name: "STAFF" } });
  const email = invite.employee.email.toLowerCase();
  const clash = await prisma.user.findUnique({ where: { email }, include: { role: true } });
  if (clash && clash.employeeId !== invite.employeeId) throw new HttpError(409, "This email address already has a SentinelOS account. Ask IT to sort it out.");
  const passwordHash = await hashPassword(password);
  const user = clash
    ? await prisma.user.update({ where: { id: clash.id }, data: { passwordHash, isActive: true, failedLoginCount: 0, lockedUntil: null } })
    : await prisma.user.create({ data: { email, name: invite.employee.name, passwordHash, roleId: role.id, employeeId: invite.employeeId } });
  await prisma.session.deleteMany({ where: { userId: user.id } });
  await prisma.portalInvite.update({ where: { id: invite.id }, data: { usedAt: new Date() } });
  await createSession(user.id);
  await audit({ actorEmail: email, action: "portal.account.activated", targetType: "Employee", targetId: invite.employeeId, success: true, ipAddress: ip });
  return NextResponse.json({ ok: true });
});

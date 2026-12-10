import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { INVITE_DAYS, newInviteToken } from "@/lib/portal";
import { portalInviteEmail } from "@/lib/ticket-format";
import { portalUrl } from "@/lib/tickets";
import { idSchema } from "@/lib/validation";

/** Creates a one-time link for the employee to set their portal password, and emails it if email is set up. */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const admin = await requirePermission("employees:manage");
  const id = idSchema.parse((await ctx.params).id);
  const e = await prisma.employee.findUnique({ where: { id } });
  if (!e || !e.isActive) throw new HttpError(404, "Employee not found");
  const clash = await prisma.user.findUnique({ where: { email: e.email.toLowerCase() } });
  if (clash && clash.employeeId !== e.id) throw new HttpError(409, `${e.email} already signs in to the console. Staff portal accounts need their own email address.`);
  const base = portalUrl();
  if (!base) throw new HttpError(422, "Set SENTINEL_PUBLIC_URL so links point to this server.");
  await prisma.portalInvite.updateMany({ where: { employeeId: id, usedAt: null }, data: { expiresAt: new Date() } });
  const t = newInviteToken();
  await prisma.portalInvite.create({ data: { employeeId: id, tokenHash: t.hash, expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000), createdById: admin.id } });
  const link = `${base}/welcome?token=${t.token}`;
  let emailed = false;
  try {
    const { getSmtp, sendEmail } = await import("@/lib/notify");
    if (await getSmtp()) {
      await sendEmail([e.email], portalInviteEmail(e.name.split(" ")[0] || e.name, link, INVITE_DAYS));
      emailed = true;
    }
  } catch {
    emailed = false;
  }
  await audit({ actor: admin, action: "portal.invite", targetType: "Employee", targetId: id, success: true, ipAddress: await clientIp(), details: { emailed } });
  return NextResponse.json({ link, emailed, expiresInDays: INVITE_DAYS });
});

/** Turns off an employee's portal access and signs them out. Their tickets stay. */
export const DELETE = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const admin = await requirePermission("employees:manage");
  const id = idSchema.parse((await ctx.params).id);
  const account = await prisma.user.findUnique({ where: { employeeId: id } });
  await prisma.portalInvite.updateMany({ where: { employeeId: id, usedAt: null }, data: { expiresAt: new Date() } });
  if (account) {
    await prisma.user.update({ where: { id: account.id }, data: { isActive: false } });
    await prisma.session.deleteMany({ where: { userId: account.id } });
  }
  await audit({ actor: admin, action: "portal.access.removed", targetType: "Employee", targetId: id, success: true, ipAddress: await clientIp() });
  return NextResponse.json({ ok: true });
});

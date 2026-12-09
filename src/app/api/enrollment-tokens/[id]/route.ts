import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";

/** Status of one enrollment code, polled by the Add device window to show "connected". */
export const GET = handler(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requirePermission("enrollment:manage");
  const id = idSchema.parse((await ctx.params).id);
  const t = await prisma.enrollmentToken.findUnique({ where: { id } });
  if (!t) throw new HttpError(404, "Not found");
  const device = t.enrolledDeviceId ? await prisma.device.findUnique({ where: { id: t.enrolledDeviceId }, select: { id: true, hostname: true } }) : null;
  return NextResponse.json({ useCount: t.useCount, maxUses: t.maxUses, expired: t.expiresAt < new Date(), revoked: !!t.revokedAt, device });
});

export const DELETE = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const user = await requirePermission("enrollment:manage");
  const id = idSchema.parse((await ctx.params).id);
  await prisma.enrollmentToken.update({ where: { id }, data: { revokedAt: new Date() } });
  await audit({ actor: user, action: "enrollment.token.revoke", targetType: "EnrollmentToken", targetId: id, success: true, ipAddress: await clientIp() });
  return NextResponse.json({ ok: true });
});

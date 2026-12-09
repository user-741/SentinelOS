import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";

/** An administrator turns off two-step sign-in for someone who lost their phone and recovery codes. */
export const DELETE = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const actor = await requirePermission("users:manage");
  const id = idSchema.parse((await ctx.params).id);
  if (id === actor.id) throw new HttpError(400, "Turn off your own two-step sign-in from your account settings");
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw new HttpError(404, "User not found");
  if (!target.totpEnabledAt) throw new HttpError(409, "Two-step sign-in is already off for this user");
  await prisma.user.update({ where: { id }, data: { totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodeHashes: [] } });
  await prisma.session.deleteMany({ where: { userId: id } });
  await audit({ actor, action: "user.twostep.reset", targetType: "User", targetId: id, success: true, ipAddress: await clientIp(), details: { email: target.email } });
  return NextResponse.json({ ok: true });
});

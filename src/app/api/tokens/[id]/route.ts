import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { can } from "@/lib/auth/rbac";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";

/** Revokes a token. Your own, or anyone's if you're an administrator. */
export const DELETE = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const user = await requirePermission("reports:export");
  const id = idSchema.parse((await ctx.params).id);
  const t = await prisma.apiToken.findUnique({ where: { id } });
  if (!t || (t.userId !== user.id && !can(user.role, "users:manage"))) throw new HttpError(404, "Token not found");
  await prisma.apiToken.update({ where: { id }, data: { revokedAt: new Date() } });
  await audit({ actor: user, action: "apitoken.revoke", targetType: "ApiToken", targetId: id, success: true, ipAddress: await clientIp(), details: { name: t.name, prefix: t.prefix } });
  return NextResponse.json({ ok: true });
});

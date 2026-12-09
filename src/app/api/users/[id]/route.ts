import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema, userUpdateSchema } from "@/lib/validation";

export const PATCH = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const actor = await requirePermission("users:manage");
  const id = idSchema.parse((await ctx.params).id);
  const input = await parseJson(req, userUpdateSchema);
  if (id === actor.id) throw new HttpError(400, "You cannot change your own role or disable your own account");
  const target = await prisma.user.findUnique({ where: { id }, include: { role: true } });
  if (!target) throw new HttpError(404, "User not found");

  // Never leave the system without an active administrator.
  const losingAdmin = target.role.name === "ADMIN" && ((input.role && input.role !== "ADMIN") || input.isActive === false);
  if (losingAdmin) {
    const admins = await prisma.user.count({ where: { isActive: true, role: { name: "ADMIN" } } });
    if (admins <= 1) throw new HttpError(400, "At least one active administrator is required");
  }

  const roleId = input.role ? (await prisma.role.findUniqueOrThrow({ where: { name: input.role } })).id : undefined;
  await prisma.user.update({ where: { id }, data: { roleId, isActive: input.isActive } });
  // Changing role or disabling an account ends that user's sessions immediately.
  await prisma.session.deleteMany({ where: { userId: id } });
  await audit({
    actor,
    action: input.isActive === false ? "user.disable" : input.isActive === true ? "user.enable" : "user.role.change",
    targetType: "User",
    targetId: id,
    success: true,
    ipAddress: await clientIp(),
    details: { email: target.email, from: target.role.name, to: input.role ?? target.role.name },
  });
  return NextResponse.json({ ok: true });
});

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { hashPassword, validatePasswordStrength } from "@/lib/auth/password";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { userCreateSchema } from "@/lib/validation";

export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const actor = await requirePermission("users:manage");
  const input = await parseJson(req, userCreateSchema);
  const weak = validatePasswordStrength(input.password);
  if (weak) throw new HttpError(422, weak);
  if (await prisma.user.findUnique({ where: { email: input.email } })) throw new HttpError(409, "A user with that email already exists");
  const role = await prisma.role.findUniqueOrThrow({ where: { name: input.role } });
  const user = await prisma.user.create({
    data: { name: input.name, email: input.email, roleId: role.id, passwordHash: await hashPassword(input.password) },
    select: { id: true, email: true, name: true },
  });
  await audit({ actor, action: "user.create", targetType: "User", targetId: user.id, success: true, ipAddress: await clientIp(), details: { email: user.email, role: input.role } });
  return NextResponse.json({ user }, { status: 201 });
});

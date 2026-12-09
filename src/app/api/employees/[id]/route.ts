import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { employeeUpdateSchema, idSchema } from "@/lib/validation";

export const PATCH = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const user = await requirePermission("employees:manage");
  const id = idSchema.parse((await ctx.params).id);
  const input = await parseJson(req, employeeUpdateSchema);
  const before = await prisma.employee.findUnique({ where: { id } });
  if (!before) throw new HttpError(404, "Employee not found");
  if (input.email && input.email !== before.email && (await prisma.employee.findUnique({ where: { email: input.email } })))
    throw new HttpError(409, "An employee with that email already exists");
  const employee = await prisma.employee.update({ where: { id }, data: input });
  await audit({
    actor: user,
    action: input.isActive === false ? "employee.deactivate" : input.isActive === true ? "employee.reactivate" : "employee.update",
    targetType: "Employee",
    targetId: id,
    success: true,
    ipAddress: await clientIp(),
    details: { email: employee.email, fields: Object.keys(input) },
  });
  return NextResponse.json({ employee });
});

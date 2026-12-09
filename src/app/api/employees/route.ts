import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { employeeCreateSchema } from "@/lib/validation";

export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("employees:manage");
  const input = await parseJson(req, employeeCreateSchema);
  if (await prisma.employee.findUnique({ where: { email: input.email } })) throw new HttpError(409, "An employee with that email already exists");
  const employee = await prisma.employee.create({ data: input });
  await audit({ actor: user, action: "employee.create", targetType: "Employee", targetId: employee.id, success: true, ipAddress: await clientIp(), details: { email: employee.email } });
  return NextResponse.json({ employee }, { status: 201 });
});

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { groupCreateSchema } from "@/lib/validation";

export const GET = handler(async () => {
  await requirePermission("devices:view");
  const groups = await prisma.deviceGroup.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { devices: true } } } });
  return NextResponse.json({ groups });
});

export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("groups:manage");
  const input = await parseJson(req, groupCreateSchema);
  if (await prisma.deviceGroup.findUnique({ where: { name: input.name } })) throw new HttpError(409, "A group with that name already exists");
  const group = await prisma.deviceGroup.create({ data: input });
  await audit({ actor: user, action: "group.create", targetType: "DeviceGroup", targetId: group.id, success: true, ipAddress: await clientIp(), details: { name: group.name } });
  return NextResponse.json({ group }, { status: 201 });
});

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";

export const DELETE = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const user = await requirePermission("groups:manage");
  const id = idSchema.parse((await ctx.params).id);
  const group = await prisma.deviceGroup.findUnique({ where: { id } });
  if (!group) throw new HttpError(404, "Group not found");
  await prisma.deviceGroup.delete({ where: { id } });
  await audit({ actor: user, action: "group.delete", targetType: "DeviceGroup", targetId: id, success: true, ipAddress: await clientIp(), details: { name: group.name } });
  return NextResponse.json({ ok: true });
});

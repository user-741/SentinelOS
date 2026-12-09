import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";

/** Removes an app from the library (its deployment history goes with it). Administrators only. */
export const DELETE = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const user = await requirePermission("packages:manage");
  const id = idSchema.parse((await ctx.params).id);
  const pkg = await prisma.softwarePackage.findUnique({ where: { id } });
  if (!pkg) throw new HttpError(404, "Package not found");
  await prisma.softwarePackage.delete({ where: { id } });
  await audit({ actor: user, action: "package.delete", targetType: "SoftwarePackage", targetId: id, success: true, ipAddress: await clientIp(), details: { name: pkg.name } });
  return NextResponse.json({ ok: true });
});

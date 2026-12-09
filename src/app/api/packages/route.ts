import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { packageSchema } from "@/lib/software-packages";

export const GET = handler(async () => {
  await requirePermission("software:view");
  const packages = await prisma.softwarePackage.findMany({ orderBy: { name: "asc" } });
  return NextResponse.json({ packages });
});

/** Adds an app to the library. Administrators only. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("packages:manage");
  const input = await parseJson(req, packageSchema);
  const pkg = await prisma.softwarePackage.create({
    data:
      input.kind === "WINGET"
        ? { kind: "WINGET", name: input.name, wingetId: input.wingetId, notes: input.notes || null, createdById: user.id }
        : { kind: "MSI", name: input.name, msiUrl: input.msiUrl, msiSha256: input.msiSha256.toUpperCase(), msiProductCode: input.msiProductCode?.toUpperCase() ?? null, notes: input.notes || null, createdById: user.id },
  });
  await audit({ actor: user, action: "package.create", targetType: "SoftwarePackage", targetId: pkg.id, success: true, ipAddress: await clientIp(), details: { name: pkg.name, kind: pkg.kind, wingetId: pkg.wingetId, msiUrl: pkg.msiUrl } });
  return NextResponse.json({ package: pkg }, { status: 201 });
});

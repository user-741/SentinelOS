import { handler } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { csvResponse, toCsv } from "@/lib/csv";

export const GET = handler(async () => {
  const user = await requirePermission("reports:export");
  const apps = await prisma.installedApplication.findMany({ orderBy: [{ name: "asc" }, { version: "asc" }], include: { device: { select: { hostname: true } } }, take: 200_000 });
  await audit({ actor: user, action: "export.software", success: true, details: { rows: apps.length } });
  return csvResponse("software", toCsv(["Application", "Version", "Publisher", "Device", "Installed", "Last seen"], apps.map((a) => [a.name, a.version, a.publisher, a.device.hostname, a.installDate, a.lastSeenAt])));
});

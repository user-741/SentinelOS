import { handler } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { csvStreamResponse, pagesById } from "@/lib/csv";

const PAGE = 5000;

export const GET = handler(async () => {
  const user = await requirePermission("reports:export");
  const total = await prisma.installedApplication.count();
  await audit({ actor: user, action: "export.software", success: true, details: { rows: total } });
  return csvStreamResponse(
    "software",
    ["Application", "Version", "Publisher", "Device", "Installed", "Last seen"],
    pagesById(
      (after?: string) => prisma.installedApplication.findMany({ orderBy: { id: "asc" }, take: PAGE, ...(after ? { cursor: { id: after }, skip: 1 } : {}), include: { device: { select: { hostname: true } } } }),
      (a) => [a.name, a.version, a.publisher, a.device.hostname, a.installDate, a.lastSeenAt],
    ),
  );
});

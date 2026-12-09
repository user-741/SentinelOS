import { handler } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { csvStreamResponse, pagesById } from "@/lib/csv";
import { describeChange } from "@/lib/changes";

const PAGE = 5000;

/** Every recorded change across all devices (or one device with ?device=<id>). */
export const GET = handler(async (req: Request) => {
  const user = await requirePermission("reports:export");
  const deviceId = new URL(req.url).searchParams.get("device") ?? undefined;
  const where = deviceId ? { deviceId } : {};
  const total = await prisma.deviceChange.count({ where });
  await audit({ actor: user, action: "export.changes", success: true, details: { rows: total, deviceId } });
  return csvStreamResponse(
    "changes",
    ["Detected", "Device", "Category", "Change", "Item", "Before", "After"],
    pagesById(
      (after?: string) => prisma.deviceChange.findMany({ where, orderBy: { id: "asc" }, take: PAGE, ...(after ? { cursor: { id: after }, skip: 1 } : {}), include: { device: { select: { hostname: true } } } }),
      (r) => [r.detectedAt, r.device.hostname, r.category, describeChange(r), r.subject, r.before, r.after],
    ),
  );
});

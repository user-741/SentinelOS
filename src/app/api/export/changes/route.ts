import { handler } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { csvResponse, toCsv } from "@/lib/csv";
import { describeChange } from "@/lib/changes";

/** Every recorded change across all devices (or one device with ?device=<id>), newest first. */
export const GET = handler(async (req: Request) => {
  const user = await requirePermission("reports:export");
  const deviceId = new URL(req.url).searchParams.get("device") ?? undefined;
  const rows = await prisma.deviceChange.findMany({
    where: deviceId ? { deviceId } : {},
    orderBy: { detectedAt: "desc" },
    take: 200_000,
    include: { device: { select: { hostname: true } } },
  });
  await audit({ actor: user, action: "export.changes", success: true, details: { rows: rows.length, deviceId } });
  return csvResponse(
    "changes",
    toCsv(["Detected", "Device", "Category", "Change", "Item", "Before", "After"], rows.map((r) => [r.detectedAt, r.device.hostname, r.category, describeChange(r), r.subject, r.before, r.after])),
  );
});

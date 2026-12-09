import "server-only";
import { prisma } from "@/lib/db";
import { effectiveStatus, freshness, healthScore } from "@/lib/device-status";
import { latestMetrics, openCriticalAlertCounts } from "@/lib/queries/devices";

export const RANGES = { "1h": 1, "6h": 6, "24h": 24, "7d": 168 } as const;
export type RangeKey = keyof typeof RANGES;

export async function getDevice(id: string) {
  const device = await prisma.device.findUnique({
    where: { id },
    include: { owner: true, group: true },
  });
  if (!device) return null;
  const [metrics, crit] = await Promise.all([latestMetrics([id]), openCriticalAlertCounts([id])]);
  const latest = metrics.get(id) ?? null;
  const input = {
    lastSeenAt: device.lastSeenAt,
    heartbeatIntervalSec: device.heartbeatIntervalSec,
    maintenanceMode: device.maintenanceMode,
    latest,
    openCriticalAlerts: crit.get(id) ?? 0,
  };
  return {
    device,
    latest,
    status: effectiveStatus(input),
    freshness: freshness(device.lastSeenAt, device.heartbeatIntervalSec),
    health: healthScore(input),
  };
}

/** Per-device metric history, bucketed so 7-day views stay light. */
export async function deviceHistory(deviceId: string, range: RangeKey) {
  const hours = RANGES[range];
  const bucketMin = hours <= 1 ? 1 : hours <= 6 ? 5 : hours <= 24 ? 10 : 60;
  const rows = await prisma.$queryRaw<
    { bucket: Date; cpu: number; memory: number; disk: number; netIn: number | null; netOut: number | null }[]
  >`
    SELECT date_bin(${`${bucketMin} minutes`}::interval, "collectedAt", TIMESTAMP '2000-01-01') AS bucket,
           AVG("cpuPercent")::float8 AS cpu, AVG("memoryPercent")::float8 AS memory, AVG("diskPercent")::float8 AS disk,
           AVG("netInBytesPerSec")::float8 AS "netIn", AVG("netOutBytesPerSec")::float8 AS "netOut"
    FROM "DeviceMetric"
    WHERE "deviceId" = ${deviceId} AND "collectedAt" >= NOW() - (${hours}::int * INTERVAL '1 hour')
    GROUP BY bucket ORDER BY bucket`;
  const r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
  return rows.map((r) => ({ t: r.bucket.toISOString(), cpu: r1(r.cpu), memory: r1(r.memory), disk: r1(r.disk), netIn: r.netIn, netOut: r.netOut }));
}

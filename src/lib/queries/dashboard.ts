import "server-only";
import { prisma } from "@/lib/db";
import { loadDeviceRows } from "@/lib/queries/devices";
import type { EffectiveStatus } from "@/lib/device-status";
import { postureSummary, type PostureReport } from "@/lib/posture";

export type HistoryPoint = { t: string; cpu: number | null; memory: number | null; devices: number };

/** Fleet-average CPU and memory over the last `hours`, bucketed server-side. */
export async function fleetHistory(hours = 24): Promise<HistoryPoint[]> {
  const bucketMin = hours <= 6 ? 5 : hours <= 24 ? 15 : 60;
  const rows = await prisma.$queryRaw<{ bucket: Date; cpu: number | null; memory: number | null; devices: bigint }[]>`
    SELECT date_bin(${`${bucketMin} minutes`}::interval, m."collectedAt", TIMESTAMP '2000-01-01') AS bucket,
           AVG(m."cpuPercent")::float8 AS cpu,
           AVG(m."memoryPercent")::float8 AS memory,
           COUNT(DISTINCT m."deviceId") AS devices
    FROM "DeviceMetric" m
    WHERE m."collectedAt" >= NOW() - (${hours}::int * INTERVAL '1 hour')
    GROUP BY bucket
    ORDER BY bucket`;
  return rows.map((r) => ({
    t: r.bucket.toISOString(),
    cpu: r.cpu === null ? null : Math.round(r.cpu * 10) / 10,
    memory: r.memory === null ? null : Math.round(r.memory * 10) / 10,
    devices: Number(r.devices),
  }));
}

export async function dashboardData() {
  const [rows, criticalAlerts, openTickets, postures, counts2, recentAlerts, recentActivity, recentlyAccessed, history] = await Promise.all([
    loadDeviceRows(),
    prisma.alert.count({ where: { severity: "CRITICAL", status: { not: "RESOLVED" } } }),
    prisma.ticket.count({ where: { status: { notIn: ["RESOLVED", "CLOSED"] } } }),
    prisma.device.findMany({ select: { posture: true } }),
    Promise.all([prisma.user.count({ where: { isActive: true } }), prisma.employee.count({ where: { isActive: true } }), prisma.device.count({ where: { ownerId: { not: null } } })]),
    prisma.alert.findMany({
      orderBy: { detectedAt: "desc" },
      take: 6,
      include: { device: { select: { id: true, hostname: true } } },
    }),
    prisma.auditLog.findMany({ orderBy: { occurredAt: "desc" }, take: 8 }),
    prisma.device.findMany({
      where: { lastAccessedAt: { not: null } },
      orderBy: { lastAccessedAt: "desc" },
      take: 5,
      select: { id: true, hostname: true, lastAccessedAt: true },
    }),
    fleetHistory(24),
  ]);

  const counts: Record<EffectiveStatus, number> = { ONLINE: 0, OFFLINE: 0, WARNING: 0, CRITICAL: 0, MAINTENANCE: 0 };
  for (const r of rows) counts[r.status]++;

  const reporting = rows.filter((r) => r.status !== "OFFLINE" && r.cpu !== null);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

  const osMap = new Map<string, number>();
  for (const r of rows) {
    const key = `${r.osName}`;
    osMap.set(key, (osMap.get(key) ?? 0) + 1);
  }

  const diskReporting = rows.filter((r) => r.disk !== null);
  const storage = {
    avgUsed: avg(diskReporting.map((r) => r.disk!)),
    lowSpace: diskReporting.filter((r) => r.disk! >= 90).length,
    reporting: diskReporting.length,
  };

  const topUtilisation = [...reporting]
    .map((r) => ({ ...r, peak: Math.max(r.cpu ?? 0, r.memory ?? 0, r.disk ?? 0) }))
    .sort((a, b) => b.peak - a.peak)
    .slice(0, 5);

  const lastCheckIn = rows.reduce<Date | null>((acc, r) => (r.lastSeenAt && (!acc || r.lastSeenAt > acc) ? r.lastSeenAt : acc), null);

  return {
    generatedAt: new Date(),
    total: rows.length,
    online: rows.length - counts.OFFLINE,
    offline: counts.OFFLINE,
    attention: counts.WARNING + counts.CRITICAL,
    stale: rows.filter((r) => r.freshness === "STALE").length,
    counts,
    criticalAlerts,
    openTickets,
    compliance: postures.reduce(
      (acc, d) => {
        acc[postureSummary(d.posture as PostureReport | null)]++;
        return acc;
      },
      { compliant: 0, at_risk: 0, unknown: 0 }
    ),
    onboarding: { users: counts2[0], employees: counts2[1], assigned: counts2[2] },
    avgCpu: avg(reporting.map((r) => r.cpu!)),
    avgMemory: avg(reporting.map((r) => r.memory!)),
    storage,
    os: [...osMap.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    topUtilisation,
    recentAlerts,
    recentActivity,
    recentlyAccessed,
    history,
    lastCheckIn,
  };
}

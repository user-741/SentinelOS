import "server-only";
import { prisma } from "@/lib/db";
import { loadDeviceRows } from "@/lib/queries/devices";
import type { EffectiveStatus } from "@/lib/device-status";
import { postureSummary, type PostureReport } from "@/lib/posture";
import { activeThreats, protectionsOff } from "@/lib/security";

/** One line in "Needs attention": what's wrong, how many, and where to deal with it. */
export type AttentionItem = { key: string; severity: "crit" | "warn" | "info"; count: number; title: string; detail: string; href: string; action: string };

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
  const now = new Date();
  const [rows, criticalAlerts, openTickets, postures, counts2, recentAlerts, recentActivity, recentChanges, history, overdueTickets, unassignedTickets, isolated, remoteTools] = await Promise.all([
    loadDeviceRows(),
    prisma.alert.count({ where: { severity: "CRITICAL", status: { not: "RESOLVED" } } }),
    prisma.ticket.count({ where: { status: { notIn: ["RESOLVED", "CLOSED"] } } }),
    prisma.device.findMany({ select: { posture: true, platform: true } }),
    Promise.all([prisma.user.count({ where: { isActive: true } }), prisma.employee.count({ where: { isActive: true } }), prisma.device.count({ where: { ownerId: { not: null } } })]),
    prisma.alert.findMany({
      orderBy: { detectedAt: "desc" },
      take: 6,
      include: { device: { select: { id: true, hostname: true } } },
    }),
    prisma.auditLog.findMany({ orderBy: { occurredAt: "desc" }, take: 8 }),
    prisma.deviceChange.findMany({ orderBy: { detectedAt: "desc" }, take: 8, include: { device: { select: { id: true, hostname: true } } } }),
    fleetHistory(24),
    prisma.ticket.count({ where: { status: { notIn: ["RESOLVED", "CLOSED"] }, slaPausedAt: null, OR: [{ resolveDueAt: { lt: now } }, { firstResponseAt: null, responseDueAt: { lt: now } }] } }),
    prisma.ticket.count({ where: { status: { notIn: ["RESOLVED", "CLOSED"] }, assigneeId: null } }),
    prisma.device.count({ where: { isolatedAt: { not: null } } }),
    prisma.alert.count({ where: { type: "REMOTE_TOOL", status: { not: "RESOLVED" } } }),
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

  let threats = 0;
  let protectionOff = 0;
  for (const p of postures) {
    const r = p.posture as PostureReport | null;
    if (activeThreats(r).length) threats++;
    if (protectionsOff(r).length) protectionOff++;
  }
  const dayAgo = now.getTime() - 86_400_000;
  const longOffline = rows.filter((r) => r.status === "OFFLINE" && (!r.lastSeenAt || r.lastSeenAt.getTime() < dayAgo)).length;
  const plural = (n: number, one: string, many = one + "s") => `${n.toLocaleString("en-AU")} ${n === 1 ? one : many}`;

  // Ordered by how much it matters to someone starting their day. Empty lines are dropped.
  const attention: AttentionItem[] = [
    { key: "threats", severity: "crit" as const, count: threats, title: `Defender found a threat on ${plural(threats, "PC")}`, detail: "Microsoft Defender couldn't remove it by itself.", href: "/security", action: "Review threats" },
    { key: "critical", severity: "crit" as const, count: criticalAlerts, title: `${plural(criticalAlerts, "critical alert")} open`, detail: "Disk nearly full, a stopped critical service or similar.", href: "/alerts", action: "Open alerts" },
    { key: "overdue", severity: "warn" as const, count: overdueTickets, title: `${plural(overdueTickets, "ticket")} past ${overdueTickets === 1 ? "its" : "their"} deadline`, detail: "Waiting on a first reply or a fix beyond the SLA.", href: "/tickets?view=overdue", action: "Open tickets" },
    { key: "isolated", severity: "warn" as const, count: isolated, title: `${plural(isolated, "PC")} cut off from the network`, detail: "Isolated until you release them.", href: "/security", action: "Review" },
    { key: "protection", severity: "warn" as const, count: protectionOff, title: `Protection is off on ${plural(protectionOff, "PC")}`, detail: "Real-time antivirus or the firewall is turned off.", href: "/devices?compliance=at_risk", action: "Show PCs" },
    { key: "remote", severity: "warn" as const, count: remoteTools, title: `${plural(remoteTools, "remote access tool")} nobody approved`, detail: "Tools like AnyDesk are often used in scams.", href: "/security", action: "Review" },
    { key: "disk", severity: "warn" as const, count: storage.lowSpace, title: `${plural(storage.lowSpace, "PC")} under 10% free disk space`, detail: "Updates fail and apps slow down when disks fill up.", href: "/devices?sort=disk&dir=desc", action: "Show PCs" },
    { key: "offline", severity: "info" as const, count: longOffline, title: `${plural(longOffline, "PC")} offline for more than a day`, detail: "Switched off, away, or the agent stopped.", href: "/devices?status=OFFLINE", action: "Show PCs" },
    { key: "unassigned", severity: "info" as const, count: unassignedTickets, title: `${plural(unassignedTickets, "open ticket")} with nobody assigned`, detail: "Someone should pick these up.", href: "/tickets?view=unassigned", action: "Open tickets" },
  ].filter((a) => a.count > 0);

  const lastCheckIn = rows.reduce<Date | null>((acc, r) => (r.lastSeenAt && (!acc || r.lastSeenAt > acc) ? r.lastSeenAt : acc), null);

  return {
    generatedAt: now,
    attention,
    platforms: postures.reduce<Record<string, number>>((acc, d) => ((acc[d.platform] = (acc[d.platform] ?? 0) + 1), acc), {}),
    total: rows.length,
    online: rows.length - counts.OFFLINE,
    offline: counts.OFFLINE,
    withIssues: counts.WARNING + counts.CRITICAL,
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
    recentChanges,
    history,
    lastCheckIn,
  };
}

import "server-only";
import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { effectiveStatus, freshness, healthScore, type EffectiveStatus, type Freshness, type LatestMetric } from "@/lib/device-status";
import type { Scope } from "@/lib/scope";

export { deviceListParams, type DeviceListParams } from "./device-params";
import type { DeviceListParams } from "./device-params";

export type DeviceRow = {
  id: string;
  hostname: string;
  osName: string;
  osVersion: string;
  ipAddress: string | null;
  ownerName: string | null;
  groupName: string | null;
  tags: string[];
  agentVersion: string | null;
  lastSeenAt: Date | null;
  status: EffectiveStatus;
  freshness: Freshness;
  health: number;
  cpu: number | null;
  memory: number | null;
  disk: number | null;
  isSimulated: boolean;
};

type MetricRow = { deviceId: string; cpuPercent: number; memoryPercent: number; diskPercent: number; collectedAt: Date };

/** Latest metric sample per device in one round trip (Postgres DISTINCT ON). */
export async function latestMetrics(deviceIds: string[]): Promise<Map<string, NonNullable<LatestMetric>>> {
  if (deviceIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<MetricRow[]>`
    SELECT DISTINCT ON ("deviceId") "deviceId", "cpuPercent", "memoryPercent", "diskPercent", "collectedAt"
    FROM "DeviceMetric"
    WHERE "deviceId" IN (${Prisma.join(deviceIds)})
    ORDER BY "deviceId", "collectedAt" DESC`;
  return new Map(rows.map((r) => [r.deviceId, r]));
}

export async function openCriticalAlertCounts(deviceIds: string[]) {
  if (deviceIds.length === 0) return new Map<string, number>();
  const rows = await prisma.alert.groupBy({
    by: ["deviceId"],
    where: { deviceId: { in: deviceIds }, status: { not: "RESOLVED" }, severity: "CRITICAL" },
    _count: true,
  });
  return new Map(rows.map((r) => [r.deviceId, r._count]));
}

/** Loads all devices in scope with their derived status. Used by the dashboard and inventory. */
export async function loadDeviceRows(scope: Scope, where: Prisma.DeviceWhereInput = {}): Promise<DeviceRow[]> {
  const devices = await prisma.device.findMany({
    where: { ...where, isSimulated: scope === "simulated" },
    include: { owner: { select: { name: true } }, group: { select: { name: true } } },
  });
  const ids = devices.map((d) => d.id);
  const [metrics, crit] = await Promise.all([latestMetrics(ids), openCriticalAlertCounts(ids)]);
  const now = Date.now();
  return devices.map((d) => {
    const latest = metrics.get(d.id) ?? null;
    const input = {
      lastSeenAt: d.lastSeenAt,
      heartbeatIntervalSec: d.heartbeatIntervalSec,
      maintenanceMode: d.maintenanceMode,
      latest,
      openCriticalAlerts: crit.get(d.id) ?? 0,
    };
    return {
      id: d.id,
      hostname: d.hostname,
      osName: d.osName,
      osVersion: d.osVersion,
      ipAddress: d.ipAddress,
      ownerName: d.owner?.name ?? null,
      groupName: d.group?.name ?? null,
      tags: d.tags,
      agentVersion: d.agentVersion,
      lastSeenAt: d.lastSeenAt,
      status: effectiveStatus(input, now),
      freshness: freshness(d.lastSeenAt, d.heartbeatIntervalSec, now),
      health: healthScore(input, now),
      cpu: latest?.cpuPercent ?? null,
      memory: latest?.memoryPercent ?? null,
      disk: latest?.diskPercent ?? null,
      isSimulated: d.isSimulated,
    };
  });
}

const STATUS_RANK: Record<EffectiveStatus, number> = { CRITICAL: 0, WARNING: 1, OFFLINE: 2, MAINTENANCE: 3, ONLINE: 4 };

export const PAGE_SIZE = 25;

export async function listDevices(scope: Scope, p: DeviceListParams) {
  const where: Prisma.DeviceWhereInput = {};
  if (p.q) {
    where.OR = [
      { hostname: { contains: p.q, mode: "insensitive" } },
      { ipAddress: { contains: p.q } },
      { serialNumber: { contains: p.q, mode: "insensitive" } },
      { owner: { name: { contains: p.q, mode: "insensitive" } } },
    ];
  }
  if (p.os) where.osName = p.os;
  if (p.group) where.groupId = p.group;
  if (p.tag) where.tags = { has: p.tag };

  let rows = await loadDeviceRows(scope, where);
  if (p.status === "ATTENTION") rows = rows.filter((r) => r.status === "WARNING" || r.status === "CRITICAL");
  else if (p.status !== "ALL") rows = rows.filter((r) => r.status === p.status);

  const dir = p.dir === "asc" ? 1 : -1;
  const num = (v: number | null) => (v === null ? -1 : v);
  rows.sort((a, b) => {
    switch (p.sort) {
      case "status":
        return (STATUS_RANK[a.status] - STATUS_RANK[b.status]) * dir;
      case "health":
        return (a.health - b.health) * dir;
      case "lastSeen":
        return ((a.lastSeenAt?.getTime() ?? 0) - (b.lastSeenAt?.getTime() ?? 0)) * dir;
      case "cpu":
        return (num(a.cpu) - num(b.cpu)) * dir;
      case "memory":
        return (num(a.memory) - num(b.memory)) * dir;
      case "disk":
        return (num(a.disk) - num(b.disk)) * dir;
      default:
        return a.hostname.localeCompare(b.hostname) * dir;
    }
  });

  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(p.page, pages);
  return { rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total, page, pages };
}

export async function inventoryFacets(scope: Scope) {
  const [os, groups, tagRows] = await Promise.all([
    prisma.device.groupBy({ by: ["osName"], where: { isSimulated: scope === "simulated" }, _count: true, orderBy: { osName: "asc" } }),
    prisma.deviceGroup.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { devices: true } } } }),
    prisma.$queryRaw<{ tag: string }[]>`SELECT DISTINCT unnest("tags") AS tag FROM "Device" WHERE "isSimulated" = ${scope === "simulated"} ORDER BY tag`,
  ]);
  return {
    os: os.map((o) => o.osName),
    groups: groups.map((g) => ({ id: g.id, name: g.name, description: g.description, count: g._count.devices })),
    tags: tagRows.map((t) => t.tag),
  };
}

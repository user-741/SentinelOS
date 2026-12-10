import "server-only";
import { prisma } from "@/lib/db";
import { effectiveStatus } from "@/lib/device-status";
import { postureSummary, type PostureReport } from "@/lib/posture";
import { slaState } from "@/lib/sla";
import { datasetDef, groupCounts, matches, sortRows, type ReportConfig, type Row } from "@/lib/report-config";

export const REPORT_ROW_LIMIT = 50_000;
const gb = (b: bigint | null) => (b === null ? null : Math.round((Number(b) / 1024 ** 3) * 10) / 10);
const hours = (a: Date, b: Date | null) => (b ? Math.round(((b.getTime() - a.getTime()) / 3_600_000) * 10) / 10 : null);

/** Reads the rows for a dataset. Filters on simple columns run in the database first. */
async function rows(dataset: ReportConfig["dataset"]): Promise<Row[]> {
  const take = REPORT_ROW_LIMIT;
  switch (dataset) {
    case "devices":
      return (
        await prisma.device.findMany({
          take,
          orderBy: { hostname: "asc" },
          select: {
            hostname: true, osName: true, osVersion: true, platform: true, manufacturer: true, model: true, serialNumber: true, status: true, lastSeenAt: true, maintenanceMode: true, heartbeatIntervalSec: true,
            posture: true, isolatedAt: true, totalRamBytes: true, totalDiskBytes: true, freeDiskBytes: true, ipAddress: true, agentVersion: true, enrolledAt: true,
            group: { select: { name: true } }, owner: { select: { name: true, department: true } },
          },
        })
      ).map((d) => ({
        hostname: d.hostname, os: d.osName, osVersion: d.osVersion, platform: d.platform, manufacturer: d.manufacturer, model: d.model, serial: d.serialNumber,
        group: d.group?.name ?? null, employee: d.owner?.name ?? null, department: d.owner?.department ?? null,
        status: effectiveStatus({ ...d, latest: null }), security: postureSummary(d.posture as PostureReport | null), isolated: !!d.isolatedAt,
        ramGb: gb(d.totalRamBytes), diskGb: gb(d.totalDiskBytes), freeGb: gb(d.freeDiskBytes), ip: d.ipAddress, agentVersion: d.agentVersion, enrolled: d.enrolledAt, lastSeen: d.lastSeenAt,
      }));
    case "alerts":
      return (
        await prisma.alert.findMany({ take, orderBy: { detectedAt: "desc" }, select: { title: true, type: true, severity: true, status: true, occurrences: true, detectedAt: true, resolvedAt: true, device: { select: { hostname: true } }, assignee: { select: { name: true } } } })
      ).map((a) => ({ title: a.title, type: a.type, severity: a.severity, status: a.status, device: a.device.hostname, assignee: a.assignee?.name ?? null, occurrences: a.occurrences, detected: a.detectedAt, resolved: a.resolvedAt, hoursOpen: hours(a.detectedAt, a.resolvedAt ?? new Date()) }));
    case "tickets":
      return (
        await prisma.ticket.findMany({
          take,
          orderBy: { number: "desc" },
          select: {
            number: true, title: true, status: true, priority: true, source: true, createdAt: true, resolvedAt: true, closedAt: true, firstResponseAt: true, responseDueAt: true, resolveDueAt: true, slaPausedAt: true,
            requester: { select: { name: true, department: true } }, assignee: { select: { name: true } }, device: { select: { hostname: true } },
          },
        })
      ).map((t) => {
        const s = slaState(t);
        const word = (x: string) => (x === "met" ? "met" : x === "missed" || x === "overdue" ? "missed" : x === "none" ? "none" : "open");
        return {
          number: t.number, title: t.title, status: t.status, priority: t.priority, source: t.source, requester: t.requester?.name ?? null, department: t.requester?.department ?? null,
          assignee: t.assignee?.name ?? null, device: t.device?.hostname ?? null, created: t.createdAt, resolved: t.resolvedAt, hoursToResolve: t.resolvedAt ? hours(t.createdAt, t.resolvedAt) : null,
          responseSla: word(s.response), resolveSla: word(s.resolve),
        };
      });
    case "software":
      return (await prisma.installedApplication.findMany({ take, orderBy: { name: "asc" }, select: { name: true, version: true, publisher: true, installDate: true, device: { select: { hostname: true } } } })).map((a) => ({ name: a.name, version: a.version, publisher: a.publisher, device: a.device.hostname, installed: a.installDate }));
    case "updates":
      return (await prisma.deviceUpdate.findMany({ take, orderBy: { detectedAt: "desc" }, select: { kb: true, title: true, severity: true, category: true, isSecurity: true, detectedAt: true, device: { select: { hostname: true } } } })).map((u) => ({ kb: u.kb, title: u.title, severity: u.severity, category: u.category, security: u.isSecurity, device: u.device.hostname, detected: u.detectedAt }));
    case "changes":
      return (await prisma.deviceChange.findMany({ take, orderBy: { detectedAt: "desc" }, select: { detectedAt: true, category: true, kind: true, subject: true, before: true, after: true, device: { select: { hostname: true } } } })).map((c) => ({ detected: c.detectedAt, device: c.device.hostname, category: c.category, kind: c.kind, subject: c.subject, before: c.before, after: c.after }));
  }
}

export async function runReport(c: ReportConfig) {
  const def = datasetDef(c.dataset)!;
  const all = await rows(c.dataset);
  const filtered = sortRows(all.filter((r) => matches(r, c.filters, def.fields)), c.sort);
  return { def, rows: filtered, groups: c.groupBy ? groupCounts(filtered, c.groupBy) : null, truncated: all.length >= REPORT_ROW_LIMIT };
}

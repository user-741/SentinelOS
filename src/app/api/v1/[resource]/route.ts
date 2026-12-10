import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handler, HttpError } from "@/lib/api";
import { apiCaller } from "@/lib/api-token";
import type { Permission } from "@/lib/auth/rbac";
import { effectiveStatus } from "@/lib/device-status";
import { postureSummary, type PostureReport } from "@/lib/posture";
import { describeChange } from "@/lib/changes";

/**
 * Read-only REST API for reports and integrations. Every list is paged:
 *   GET /api/v1/<resource>?limit=100&cursor=<nextCursor>
 * Answers { data: [...], nextCursor: string | null }. See Help > API for the fields.
 */
type Page = { limit: number; cursor?: string; q: URLSearchParams };
const page = (p: Page) => ({ take: p.limit + 1, ...(p.cursor ? { cursor: { id: p.cursor }, skip: 1 } : {}) });
const since = (q: URLSearchParams, name = "since") => {
  const v = q.get(name);
  if (!v) return undefined;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new HttpError(422, `${name} must be an ISO date, for example 2026-12-01T00:00:00Z`);
  return d;
};

const RESOURCES: Record<string, { permission: Permission; list: (p: Page) => Promise<{ id: string }[]> }> = {
  devices: {
    permission: "devices:view",
    list: async (p) =>
      (
        await prisma.device.findMany({
          orderBy: { id: "asc" },
          ...page(p),
          include: { group: { select: { name: true } }, owner: { select: { id: true, name: true } }, metrics: { orderBy: { collectedAt: "desc" }, take: 1, select: { cpuPercent: true, memoryPercent: true, diskPercent: true } } },
        })
      ).map((d) => ({
        id: d.id,
        hostname: d.hostname,
        status: effectiveStatus({ ...d, latest: null }),
        osName: d.osName,
        osVersion: d.osVersion,
        osBuild: d.osBuild,
        manufacturer: d.manufacturer,
        model: d.model,
        serialNumber: d.serialNumber,
        ipAddress: d.ipAddress,
        agentVersion: d.agentVersion,
        lastSeenAt: d.lastSeenAt,
        group: d.group?.name ?? null,
        employee: d.owner,
        security: postureSummary(d.posture as PostureReport | null),
        latestMetrics: d.metrics[0] ?? null,
      })),
  },
  alerts: {
    permission: "alerts:view",
    list: async (p) => {
      const status = p.q.get("status");
      return (
        await prisma.alert.findMany({
          where: { ...(status === "open" ? { status: { not: "RESOLVED" } } : status === "resolved" ? { status: "RESOLVED" } : {}), ...(since(p.q) ? { detectedAt: { gte: since(p.q) } } : {}) },
          orderBy: { id: "asc" },
          ...page(p),
          include: { device: { select: { hostname: true } } },
        })
      ).map((a) => ({ id: a.id, type: a.type, severity: a.severity, status: a.status, title: a.title, description: a.description, recommendation: a.recommendation, deviceId: a.deviceId, hostname: a.device.hostname, detectedAt: a.detectedAt, lastSeenAt: a.lastSeenAt, resolvedAt: a.resolvedAt, ticketId: a.ticketId }));
    },
  },
  tickets: {
    permission: "tickets:view",
    list: async (p) =>
      (
        await prisma.ticket.findMany({ orderBy: { id: "asc" }, ...page(p), include: { assignee: { select: { name: true } }, requester: { select: { id: true, name: true } }, device: { select: { hostname: true } } } })
      ).map((t) => ({ id: t.id, number: t.number, title: t.title, status: t.status, priority: t.priority, deviceId: t.deviceId, hostname: t.device?.hostname ?? null, requester: t.requester, assignee: t.assignee?.name ?? null, source: t.source, createdAt: t.createdAt, firstResponseAt: t.firstResponseAt, resolvedAt: t.resolvedAt, closedAt: t.closedAt, responseDueAt: t.responseDueAt, resolveDueAt: t.resolveDueAt, responseBreached: !!t.responseBreachedAt, resolveBreached: !!t.resolveBreachedAt })),
  },
  changes: {
    permission: "devices:view",
    list: async (p) =>
      (
        await prisma.deviceChange.findMany({
          where: { ...(since(p.q) ? { detectedAt: { gte: since(p.q) } } : {}), ...(p.q.get("deviceId") ? { deviceId: p.q.get("deviceId")! } : {}) },
          orderBy: { id: "asc" },
          ...page(p),
          include: { device: { select: { hostname: true } } },
        })
      ).map((c) => ({ id: c.id, deviceId: c.deviceId, hostname: c.device.hostname, detectedAt: c.detectedAt, category: c.category, kind: c.kind, subject: c.subject, before: c.before, after: c.after, description: describeChange(c) })),
  },
  updates: {
    permission: "updates:view",
    list: async (p) =>
      (await prisma.deviceUpdate.findMany({ orderBy: { id: "asc" }, ...page(p), include: { device: { select: { hostname: true } } } })).map((u) => ({
        id: u.id,
        deviceId: u.deviceId,
        hostname: u.device.hostname,
        kb: u.kb,
        title: u.title,
        severity: u.severity,
        category: u.category,
        isSecurity: u.isSecurity,
        sizeBytes: u.sizeBytes === null ? null : Number(u.sizeBytes),
        detectedAt: u.detectedAt,
      })),
  },
  software: {
    permission: "software:view",
    list: async (p) =>
      (await prisma.installedApplication.findMany({ orderBy: { id: "asc" }, ...page(p), include: { device: { select: { hostname: true } } } })).map((a) => ({ id: a.id, deviceId: a.deviceId, hostname: a.device.hostname, name: a.name, version: a.version, publisher: a.publisher, installDate: a.installDate })),
  },
  employees: {
    permission: "employees:view",
    list: async (p) =>
      (await prisma.employee.findMany({ orderBy: { id: "asc" }, ...page(p), include: { devices: { select: { id: true, hostname: true } } } })).map((e) => ({ id: e.id, name: e.name, email: e.email, department: e.department, jobTitle: e.jobTitle, adUsername: e.adUsername, isActive: e.isActive, devices: e.devices })),
  },
};

export const GET = handler(async (req: Request, ctx: { params: Promise<{ resource: string }> }) => {
  const { resource } = await ctx.params;
  const r = RESOURCES[resource];
  if (!r) throw new HttpError(404, `Unknown resource. Available: ${Object.keys(RESOURCES).join(", ")}`);
  await apiCaller(req, r.permission);
  const q = new URL(req.url).searchParams;
  const limit = Math.min(1000, Math.max(1, Number(q.get("limit")) || 100));
  const cursor = q.get("cursor") ?? undefined;
  if (cursor && !/^[a-z0-9]{10,40}$/.test(cursor)) throw new HttpError(422, "Invalid cursor");
  const rows = await r.list({ limit, cursor, q });
  const more = rows.length > limit;
  const data = more ? rows.slice(0, limit) : rows;
  return NextResponse.json({ data, nextCursor: more ? data[data.length - 1].id : null }, { headers: { "cache-control": "no-store" } });
});

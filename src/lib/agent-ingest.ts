import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/api";
import { evaluateDeviceAlerts, evaluateSecurityAlerts } from "@/lib/alerts";
import { diffApps, diffFacts, diffPosture, diffServices, MAX_CHANGES_PER_CHECKIN, type Change, type DeviceFacts } from "@/lib/changes";
import type { PostureReport } from "@/lib/posture";
import type { AgentHealth } from "@/lib/security";
import { CRITICAL_SERVICES, mapServiceState, parseInstallDate, type Inventory } from "@/lib/agent-schema";
import type { z } from "zod";
import { audit } from "@/lib/audit";
import type { factsSchema, metricsSchema } from "@/lib/agent-schema";

type Facts = z.infer<typeof factsSchema>;
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
type Metrics = z.infer<typeof metricsSchema>;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const big = (n?: number) => (n === undefined ? undefined : BigInt(Math.round(n)));

/** Device credentials look like `sdc_<deviceId>_<secret>`. Only a hash of the secret is stored. */
export function issueCredential(deviceId: string) {
  const secret = randomBytes(32).toString("base64url");
  return { credential: `sdc_${deviceId}_${secret}`, secretHash: sha256(secret) };
}

/** Authenticates an agent request. 410 tells the agent it was removed and should uninstall itself. */
export async function authenticateAgent(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const m = /^Bearer sdc_([a-z0-9]{20,40})_([A-Za-z0-9_-]{30,60})$/.exec(auth);
  if (!m) throw new HttpError(401, "Missing or malformed device credential");
  const [, deviceId, secret] = m;
  const cred = await prisma.deviceCredential.findUnique({ where: { deviceId }, include: { device: true } });
  if (!cred || cred.revokedAt) throw new HttpError(410, "This device has been removed from SentinelOS");
  const a = Buffer.from(sha256(secret), "hex");
  const b = Buffer.from(cred.secretHash, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(401, "Invalid device credential");
  return cred.device;
}

export function deviceFieldsFromFacts(f: Facts) {
  return {
    hostname: f.hostname,
    osName: f.osName,
    osVersion: f.osVersion,
    osBuild: f.osBuild ?? null,
    manufacturer: f.manufacturer ?? null,
    model: f.model ?? null,
    serialNumber: f.serialNumber ?? null,
    cpuModel: f.cpuModel ?? null,
    cpuCores: f.cpuCores ?? null,
    totalRamBytes: big(f.totalRamBytes) ?? null,
    totalDiskBytes: big(f.totalDiskBytes) ?? null,
    freeDiskBytes: big(f.freeDiskBytes) ?? null,
    ipAddress: f.ipAddress ?? null,
    macAddress: f.macAddress ?? null,
    ...(f.addresses ? { addresses: f.addresses } : {}),
    vpnName: f.vpnName ?? null,
    platform: f.platform ?? "windows",
  };
}

type KnownDevice = { id: string; hostname: string; lastSeenAt?: Date | null; posture?: unknown; isolatedAt?: Date | null } & DeviceFacts;

/** The agent is the source of truth for isolation (it may have released itself when time ran out). */
function isolationFrom(since: string | null | undefined, current: Date | null | undefined): Date | null {
  if (!since) return null;
  const d = new Date(since);
  return Number.isNaN(d.getTime()) ? (current ?? new Date()) : d;
}

export async function recordCheckin(device: KnownDevice, agentVersion: string, facts: Facts, metrics: Metrics, inventory?: Inventory, posture?: unknown, agentHealth?: AgentHealth, seenFrom?: string | null) {
  const now = new Date();
  // Compare with what this device reported last time. A device's first check-in is the baseline.
  const changes: Change[] = [];
  if (device.lastSeenAt) {
    const f = deviceFieldsFromFacts(facts);
    changes.push(...diffFacts(device, { ...f, osVersion: f.osVersion }));
    if (posture !== undefined) changes.push(...diffPosture(device.posture as PostureReport | null, posture as PostureReport));
  }
  // Three independent writes, one after another. Not one transaction: under heavy load a
  // transaction has to wait for a free connection to start, while single queries simply queue.
  await prisma.device.update({
    where: { id: device.id },
    data: { ...deviceFieldsFromFacts(facts), agentVersion, lastSeenAt: now, ...(posture !== undefined ? { posture: posture as never, postureAt: now } : {}), ...(agentHealth ? { agentHealth: agentHealth as never, isolatedAt: isolationFrom(agentHealth.isolatedSince, device.isolatedAt) } : {}), ...(seenFrom ? { lastSeenFrom: seenFrom } : {}) },
  });
  await prisma.deviceHeartbeat.create({ data: { deviceId: device.id, receivedAt: now, agentVersion, uptimeSec: facts.uptimeSec ?? null } });
  await prisma.deviceMetric.create({
    data: {
      deviceId: device.id,
      collectedAt: now,
      cpuPercent: metrics.cpuPercent,
      memoryPercent: metrics.memoryPercent,
      memoryUsedBytes: big(metrics.memoryUsedBytes) ?? null,
      diskPercent: metrics.diskPercent,
      diskFreeBytes: big(metrics.diskFreeBytes) ?? null,
      netInBytesPerSec: metrics.netInBytesPerSec ?? null,
      netOutBytesPerSec: metrics.netOutBytesPerSec ?? null,
      processCount: metrics.processCount ?? null,
    },
  });
  if (inventory) changes.push(...(await replaceInventory(device.id, inventory, now)));
  if (changes.length)
    await prisma.deviceChange.createMany({
      data: changes.slice(0, MAX_CHANGES_PER_CHECKIN).map((c) => ({ deviceId: device.id, detectedAt: now, category: c.category, kind: c.kind, subject: c.subject.slice(0, 300), before: c.before?.slice(0, 300) ?? null, after: c.after?.slice(0, 300) ?? null })),
    });
  await evaluateDeviceAlerts(prisma, device.id, facts.hostname);
  const approved = inventory?.applications ? ((await prisma.appSetting.findUnique({ where: { key: "approvedRemoteTools" } }))?.value as string[] | undefined) ?? [] : [];
  await evaluateSecurityAlerts(prisma, device.id, facts.hostname, {
    posture: posture as PostureReport | undefined,
    agentHealth,
    agentVersion,
    appNames: inventory?.applications?.map((a) => a.name),
    approvedTools: approved,
    tamper: agentHealth?.tamper,
  });
  if (agentHealth?.tamper?.length)
    for (const t of agentHealth.tamper)
      await audit({ actorEmail: "agent", action: "agent.tamper", targetType: "Device", targetId: device.id, deviceId: device.id, success: false, details: { hostname: facts.hostname, what: t.what, at: t.at } });
}

/**
 * Inventory snapshots replace the previous ones, so removed apps and services disappear.
 * Returns the differences from the previous snapshot for the change timeline.
 */
async function replaceInventory(deviceId: string, inv: Inventory, now: Date): Promise<Change[]> {
  const ops: ((tx: Tx) => Promise<unknown>)[] = [];
  const changes: Change[] = [];
  if (inv.applications) {
    const old = await prisma.installedApplication.findMany({ where: { deviceId }, select: { name: true, version: true } });
    changes.push(...diffApps(old, inv.applications));
    const seen = new Set<string>();
    const apps = inv.applications.filter((a) => {
      const k = `${a.name}\u0000${a.version ?? ""}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    ops.push((tx) => tx.installedApplication.deleteMany({ where: { deviceId } }));
    ops.push((tx) => tx.installedApplication.createMany({
        data: apps.map((a) => ({ deviceId, name: a.name, version: a.version ?? null, publisher: a.publisher ?? null, installDate: parseInstallDate(a.installDate), lastSeenAt: now })),
        skipDuplicates: true,
      })
    );
  }
  if (inv.services) {
    const old = await prisma.windowsService.findMany({ where: { deviceId }, select: { name: true, displayName: true, startType: true } });
    changes.push(...diffServices(old, inv.services));
    const seen = new Set<string>();
    const svcs = inv.services.filter((s) => (seen.has(s.name) ? false : (seen.add(s.name), true)));
    ops.push((tx) => tx.windowsService.deleteMany({ where: { deviceId } }));
    ops.push((tx) => tx.windowsService.createMany({
        data: svcs.map((s) => ({ deviceId, name: s.name, displayName: s.displayName || s.name, state: mapServiceState(s.state), startType: s.startType, isCritical: CRITICAL_SERVICES.has(s.name) })),
        skipDuplicates: true,
      })
    );
  }
  if (inv.processes) {
    ops.push((tx) => tx.processSnapshot.deleteMany({ where: { deviceId } }));
    const procs = inv.processes;
    ops.push((tx) => tx.processSnapshot.create({ data: { deviceId, collectedAt: now, processes: procs } }));
  }
  if (inv.networkInterfaces) {
    const seen = new Set<string>();
    const nics = inv.networkInterfaces.filter((n) => (seen.has(n.name) ? false : (seen.add(n.name), true)));
    ops.push((tx) => tx.networkInterface.deleteMany({ where: { deviceId } }));
    ops.push((tx) => tx.networkInterface.createMany({
        data: nics.map((n) => ({
          deviceId,
          name: n.name,
          macAddress: n.macAddress ?? null,
          ipv4: n.ipv4 ?? [],
          ipv6: n.ipv6 ?? [],
          gateway: n.gateway ?? null,
          dnsServers: n.dnsServers ?? [],
          isUp: n.isUp ?? true,
          speedMbps: n.speedMbps ?? null,
        })),
      })
    );
  }
  if (inv.events?.length) {
    // Append new events only (the agent sends the last 24 hours each time).
    const latest = await prisma.securityEvent.findFirst({ where: { deviceId }, orderBy: { occurredAt: "desc" }, select: { occurredAt: true } });
    const fresh = inv.events.filter((e) => !latest || e.occurredAt > latest.occurredAt);
    if (fresh.length)
      ops.push((tx) => tx.securityEvent.createMany({ data: fresh.map((e) => ({ deviceId, occurredAt: e.occurredAt, source: e.source, eventId: e.eventId ?? null, level: e.level, message: e.message })) }));
    ops.push((tx) => tx.securityEvent.deleteMany({ where: { deviceId, occurredAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } }));
  }
  if (ops.length) await prisma.$transaction(async (tx) => {
    for (const op of ops) await op(tx);
  }, { maxWait: 20_000, timeout: 60_000 });
  return changes;
}

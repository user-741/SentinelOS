/**
 * Alert engine. Raises alerts from real device telemetry, deduplicates them while the
 * condition lasts, and resolves them automatically when it clears.
 * No "server-only" import: the background offline sweep also runs from instrumentation.
 */
import type { PrismaClient, AlertSeverity, AlertType } from "@/generated/prisma/client";

type Db = Pick<PrismaClient, "alert" | "alertRule" | "deviceMetric" | "device" | "windowsService">;

const RECOMMEND: Record<string, string> = {
  HIGH_CPU: "Open the device's Processes tab to find what is using the CPU. Restart or update the application if it is stuck.",
  HIGH_MEMORY: "Check the Processes tab for memory-heavy applications. Closing unused apps or adding RAM will help.",
  LOW_DISK: "Run Disk Cleanup (cleanmgr) and empty the Recycle Bin. Uninstall unused applications. Do not delete user files.",
  DEVICE_OFFLINE: "Check that the computer is switched on and connected to the network. The agent runs every minute once it is back.",
  SERVICE_STOPPED: "A Windows service that should be running has stopped. Restart it from Services (services.msc) and check the System event log.",
};

const DEFAULTS: Record<string, { threshold: number; durationSec: number; severity: AlertSeverity; enabled: boolean }> = {
  HIGH_CPU: { threshold: 90, durationSec: 300, severity: "WARNING", enabled: true },
  HIGH_MEMORY: { threshold: 90, durationSec: 300, severity: "WARNING", enabled: true },
  LOW_DISK: { threshold: 10, durationSec: 0, severity: "CRITICAL", enabled: true },
  DEVICE_OFFLINE: { threshold: 3, durationSec: 0, severity: "WARNING", enabled: true },
  SERVICE_STOPPED: { threshold: 1, durationSec: 60, severity: "CRITICAL", enabled: true },
};

let cache: { at: number; value: typeof DEFAULTS } | null = null;
async function rules(db: Db) {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const rows = await db.alertRule.findMany();
  const out = { ...DEFAULTS };
  for (const r of rows) out[r.type] = { threshold: r.threshold, durationSec: r.durationSec, severity: r.severity, enabled: r.enabled };
  cache = { at: Date.now(), value: out };
  return out;
}

type Want = { type: AlertType; key: string; active: boolean; severity: AlertSeverity; title: string; description: string };
type OpenAlert = { id: string; dedupeKey: string };

/**
 * Applies the desired state of a set of alerts for one device using the already-loaded open
 * alerts: opens new ones, refreshes ongoing ones, resolves cleared ones. Writes only on change.
 */
async function apply(db: Db, deviceId: string, open: OpenAlert[], wants: Want[]) {
  const byKey = new Map(open.map((a) => [a.dedupeKey, a]));
  const now = new Date();
  const writes: Promise<unknown>[] = [];
  for (const w of wants) {
    const existing = byKey.get(w.key);
    if (w.active && existing) writes.push(db.alert.update({ where: { id: existing.id }, data: { lastSeenAt: now, occurrences: { increment: 1 }, description: w.description } }));
    else if (w.active) writes.push(db.alert.create({ data: { deviceId, type: w.type, severity: w.severity, title: w.title, description: w.description, recommendation: RECOMMEND[w.type] ?? null, dedupeKey: w.key } }));
    else if (existing) writes.push(db.alert.update({ where: { id: existing.id }, data: { status: "RESOLVED", resolvedAt: now } }));
  }
  await Promise.all(writes);
}

/** Evaluate resource and service alerts for one device after a check-in (4 reads, writes only on change). */
export async function evaluateDeviceAlerts(db: Db, deviceId: string, hostname: string) {
  const r = await rules(db);
  const windowSec = Math.max(r.HIGH_CPU.durationSec, r.HIGH_MEMORY.durationSec, 60);
  const [recent, services, open] = await Promise.all([
    db.deviceMetric.findMany({ where: { deviceId, collectedAt: { gte: new Date(Date.now() - windowSec * 1000) } }, orderBy: { collectedAt: "desc" }, select: { cpuPercent: true, memoryPercent: true, diskPercent: true, collectedAt: true } }),
    db.windowsService.findMany({ where: { deviceId, isCritical: true }, select: { name: true, displayName: true, state: true, startType: true } }),
    db.alert.findMany({ where: { deviceId, status: { not: "RESOLVED" } }, select: { id: true, dedupeKey: true } }),
  ]);
  const wants: Want[] = [];

  for (const [type, field, label] of [
    ["HIGH_CPU", "cpuPercent", "CPU"],
    ["HIGH_MEMORY", "memoryPercent", "Memory"],
  ] as const) {
    const rule = r[type];
    const cutoff = Date.now() - Math.max(rule.durationSec, 60) * 1000;
    const values = recent.filter((m) => m.collectedAt.getTime() >= cutoff).map((m) => m[field]);
    // Sustained: enough samples to cover most of the window, and all at or above the threshold.
    const needed = Math.max(1, Math.floor(rule.durationSec / 60) - 1);
    const active = rule.enabled && values.length >= needed && values.every((v) => v >= rule.threshold);
    const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
    wants.push({ type, key: `${deviceId}:${type}`, active, severity: rule.severity, title: `${label} above ${rule.threshold}% on ${hostname}`, description: `${label} has averaged ${avg.toFixed(0)}% for the last ${Math.round(rule.durationSec / 60)} minutes.` });
  }

  const latest = recent[0];
  if (latest) {
    const free = 100 - latest.diskPercent;
    wants.push({ type: "LOW_DISK", key: `${deviceId}:LOW_DISK`, active: r.LOW_DISK.enabled && free < r.LOW_DISK.threshold, severity: r.LOW_DISK.severity, title: `Low disk space on ${hostname} (C:)`, description: `Only ${free.toFixed(1)}% free on the system drive.` });
  }

  for (const s of services)
    wants.push({
      type: "SERVICE_STOPPED",
      key: `${deviceId}:SERVICE_STOPPED:${s.name}`,
      active: r.SERVICE_STOPPED.enabled && s.startType === "Automatic" && s.state === "STOPPED",
      severity: r.SERVICE_STOPPED.severity,
      title: `${s.displayName} stopped on ${hostname}`,
      description: `The automatic service "${s.name}" is not running.`,
    });
  // A service that disappeared from the inventory can no longer be "stopped".
  for (const a of open) if (a.dedupeKey.startsWith(`${deviceId}:SERVICE_STOPPED:`) && !wants.some((w) => w.key === a.dedupeKey)) wants.push({ type: "SERVICE_STOPPED", key: a.dedupeKey, active: false, severity: "INFO", title: "", description: "" });

  // The device is talking to us, so it is not offline.
  wants.push({ type: "DEVICE_OFFLINE", key: `${deviceId}:DEVICE_OFFLINE`, active: false, severity: "WARNING", title: "", description: "" });
  await apply(db, deviceId, open, wants);
}

/** Periodic sweep: raise "stopped checking in" for devices silent for N heartbeat intervals. */
export async function sweepOfflineDevices(db: Db) {
  const rule = (await rules(db)).DEVICE_OFFLINE;
  if (!rule.enabled) return;
  const devices = await db.device.findMany({ where: { maintenanceMode: false, lastSeenAt: { not: null } }, select: { id: true, hostname: true, lastSeenAt: true, heartbeatIntervalSec: true } });
  const now = Date.now();
  for (const d of devices) {
    const limitMs = Math.max(d.heartbeatIntervalSec * rule.threshold, 180) * 1000;
    const silentMs = now - d.lastSeenAt!.getTime();
    if (silentMs <= limitMs) continue;
    const open = await db.alert.findMany({ where: { deviceId: d.id, dedupeKey: `${d.id}:DEVICE_OFFLINE`, status: { not: "RESOLVED" } }, select: { id: true, dedupeKey: true } });
    await apply(db, d.id, open, [{ type: "DEVICE_OFFLINE", key: `${d.id}:DEVICE_OFFLINE`, active: true, severity: rule.severity, title: `${d.hostname} stopped checking in`, description: `No check-in for ${Math.round(silentMs / 60000)} minutes.` }]);
  }
}

/** Called after alert rules are edited so the next check-in uses them. */
export function clearAlertRuleCache() {
  cache = null;
}

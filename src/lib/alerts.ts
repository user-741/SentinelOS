/**
 * Alert engine. Raises alerts from real device telemetry, deduplicates them while the
 * condition lasts, and resolves them automatically when it clears.
 * No "server-only" import: the background offline sweep also runs from instrumentation.
 */
import type { PrismaClient, AlertSeverity, AlertType } from "@/generated/prisma/client";
import type { PostureReport } from "@/lib/posture";
import { activeThreats, agentProblems, protectionsOff, THREAT_STATUS, unapprovedRemoteTools, type AgentHealth } from "@/lib/security";

type Db = Pick<PrismaClient, "alert" | "alertRule" | "deviceMetric" | "device" | "windowsService">;

const RECOMMEND: Record<string, string> = {
  HIGH_CPU: "Open the device's Processes tab to find what is using the CPU. Restart or update the application if it is stuck.",
  HIGH_MEMORY: "Check the Processes tab for memory-heavy applications. Closing unused apps or adding RAM will help.",
  LOW_DISK: "Run Disk Cleanup (cleanmgr) and empty the Recycle Bin. Uninstall unused applications. Do not delete user files.",
  DEVICE_OFFLINE: "Check that the computer is switched on and connected to the network. The agent runs every minute once it is back.",
  SERVICE_STOPPED: "A Windows service that should be running has stopped. Restart it from Services (services.msc) and check the System event log.",
  DEFENDER_THREAT: "Open the PC's Security tab to see what Microsoft Defender found and where. Run a full scan from Security Centre, and find out how it got there.",
  SECURITY_OFF: "Something turned a security protection off. Turn it back on (Windows Security app) and check the PC's Changes tab for what changed first.",
  AGENT_PROBLEM: "Run Repair agent from the PC's Commands tab. If the PC is offline, reinstall the agent with Add device; it keeps its history. If the agent refused unsigned code, SentinelOS on this computer may have been changed: check the audit log and reinstall SentinelOS from the official download.",
  REMOTE_TOOL: "Check with the user whether they installed it and why: scammers ask people to install these. Remove it, or approve it in Security Centre if your team uses it.",
  TAMPER: "Someone on this PC tried to stop or remove SentinelOS, and the agent undid it. Find out who was signed in (the PC's Activity tab) and talk to them. If they don't need to be an administrator, make them a standard user.",
};

const DEFAULTS: Record<string, { threshold: number; durationSec: number; severity: AlertSeverity; enabled: boolean }> = {
  HIGH_CPU: { threshold: 90, durationSec: 300, severity: "WARNING", enabled: true },
  HIGH_MEMORY: { threshold: 90, durationSec: 300, severity: "WARNING", enabled: true },
  LOW_DISK: { threshold: 10, durationSec: 0, severity: "CRITICAL", enabled: true },
  DEVICE_OFFLINE: { threshold: 3, durationSec: 0, severity: "WARNING", enabled: true },
  SERVICE_STOPPED: { threshold: 1, durationSec: 60, severity: "CRITICAL", enabled: true },
  DEFENDER_THREAT: { threshold: 1, durationSec: 0, severity: "CRITICAL", enabled: true },
  SECURITY_OFF: { threshold: 1, durationSec: 0, severity: "CRITICAL", enabled: true },
  AGENT_PROBLEM: { threshold: 1, durationSec: 0, severity: "WARNING", enabled: true },
  REMOTE_TOOL: { threshold: 1, durationSec: 0, severity: "WARNING", enabled: true },
  TAMPER: { threshold: 1, durationSec: 0, severity: "CRITICAL", enabled: true },
};

/** Alert types and their default settings, for the Settings page (rules saved before a type existed). */
export const ALERT_DEFAULTS = DEFAULTS;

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

/**
 * Security and agent-health alerts for one device, from the report it just sent. Each kind is
 * only evaluated when its data arrived (security every hour with the inventory; health every run).
 */
export async function evaluateSecurityAlerts(
  db: Db,
  deviceId: string,
  hostname: string,
  input: { posture?: PostureReport; agentHealth?: AgentHealth; agentVersion?: string; appNames?: string[]; approvedTools?: string[]; tamper?: { at: Date; what: string }[] },
) {
  const r = await rules(db);
  const open = await db.alert.findMany({ where: { deviceId, status: { not: "RESOLVED" }, type: { in: ["DEFENDER_THREAT", "SECURITY_OFF", "AGENT_PROBLEM", "REMOTE_TOOL", "TAMPER"] } }, select: { id: true, dedupeKey: true } });
  const wants: Want[] = [];
  if (input.posture) {
    const threats = activeThreats(input.posture);
    wants.push({
      type: "DEFENDER_THREAT",
      key: `${deviceId}:DEFENDER_THREAT`,
      active: r.DEFENDER_THREAT.enabled && threats.length > 0,
      severity: r.DEFENDER_THREAT.severity,
      title: `Microsoft Defender found ${threats.length === 1 ? `${threats[0].name || "a threat"}` : `${threats.length} threats`} on ${hostname}`,
      description: threats.map((t) => `${t.name || "Unknown threat"}: ${THREAT_STATUS[t.status ?? 0] ?? "Unknown"}${t.resources?.[0] ? ` (${t.resources[0]})` : ""}`).join("; ").slice(0, 900),
    });
    const off = protectionsOff(input.posture);
    wants.push({ type: "SECURITY_OFF", key: `${deviceId}:SECURITY_OFF`, active: r.SECURITY_OFF.enabled && off.length > 0, severity: r.SECURITY_OFF.severity, title: `${off.join(", ")} turned off on ${hostname}`, description: `These protections are off: ${off.join(", ")}.` });
  }
  if (input.agentHealth) {
    const problems = agentProblems(input.agentHealth, input.agentVersion);
    wants.push({ type: "AGENT_PROBLEM", key: `${deviceId}:AGENT_PROBLEM`, active: r.AGENT_PROBLEM.enabled && problems.length > 0, severity: r.AGENT_PROBLEM.severity, title: `The SentinelOS agent on ${hostname} needs attention`, description: problems.join(". ").slice(0, 900) });
  }
  if (input.appNames) {
    const tools = unapprovedRemoteTools(input.appNames, input.approvedTools ?? []);
    for (const t of tools) wants.push({ type: "REMOTE_TOOL", key: `${deviceId}:REMOTE_TOOL:${t.id}`, active: r.REMOTE_TOOL.enabled, severity: r.REMOTE_TOOL.severity, title: `${t.name} is installed on ${hostname}`, description: `Found "${t.app}". It isn't on your list of approved remote-access tools.` });
    for (const a of open) if (a.dedupeKey.startsWith(`${deviceId}:REMOTE_TOOL:`) && !wants.some((w) => w.key === a.dedupeKey)) wants.push({ type: "REMOTE_TOOL", key: a.dedupeKey, active: false, severity: "INFO", title: "", description: "" });
  }
  // Tampering stays open until someone deals with it: it is never resolved automatically.
  if (input.tamper?.length && r.TAMPER.enabled) {
    const lines = input.tamper.map((t) => t.what);
    wants.push({ type: "TAMPER", key: `${deviceId}:TAMPER`, active: true, severity: r.TAMPER.severity, title: `Someone tried to stop or remove SentinelOS on ${hostname}`, description: lines.join(" ").slice(0, 900) });
  }
  await apply(db, deviceId, open, wants);
}

/** Periodic sweep: raise "stopped checking in" for devices silent for N heartbeat intervals. */
export async function sweepOfflineDevices(db: Db) {
  const rule = (await rules(db)).DEVICE_OFFLINE;
  if (!rule.enabled) return;
  const devices = await db.device.findMany({ where: { maintenanceMode: false, lastSeenAt: { not: null } }, select: { id: true, hostname: true, lastSeenAt: true, heartbeatIntervalSec: true, agentHealth: true } });
  const now = Date.now();
  for (const d of devices) {
    const limitMs = Math.max(d.heartbeatIntervalSec * rule.threshold, 180) * 1000;
    const silentMs = now - d.lastSeenAt!.getTime();
    if (silentMs <= limitMs) continue;
    const open = await db.alert.findMany({ where: { deviceId: d.id, dedupeKey: `${d.id}:DEVICE_OFFLINE`, status: { not: "RESOLVED" } }, select: { id: true, dedupeKey: true } });
    await apply(db, d.id, open, [{ type: "DEVICE_OFFLINE", key: `${d.id}:DEVICE_OFFLINE`, active: true, severity: rule.severity, title: `${d.hostname} stopped checking in`, description: `No check-in for ${Math.round(silentMs / 60000)} minutes.${(d.agentHealth as { protection?: { on?: boolean } } | null)?.protection?.on ? " If the PC is switched on and connected, the agent may have been removed by force: agent protection was on." : ""}` }]);
  }
}

/** Called after alert rules are edited so the next check-in uses them. */
export function clearAlertRuleCache() {
  cache = null;
}

/**
 * Pure functions that turn stored telemetry into the status an operator sees.
 * Kept free of I/O so they are easy to unit test.
 */

export type EffectiveStatus = "ONLINE" | "OFFLINE" | "WARNING" | "CRITICAL" | "MAINTENANCE";
export type Freshness = "LIVE" | "STALE" | "OFFLINE" | "NEVER";

export type LatestMetric = {
  cpuPercent: number;
  memoryPercent: number;
  diskPercent: number;
  collectedAt: Date;
} | null;

export type StatusInput = {
  lastSeenAt: Date | null;
  heartbeatIntervalSec: number;
  maintenanceMode: boolean;
  latest: LatestMetric;
  openCriticalAlerts?: number;
};

export const THRESHOLDS = {
  cpu: { warn: 85, crit: 95 },
  memory: { warn: 85, crit: 95 },
  disk: { warn: 90, crit: 95 },
} as const;

/** A device is stale after missing 1.5 heartbeats and offline after 3 (minimum 3 minutes). */
export function freshnessWindows(intervalSec: number) {
  const staleAfterMs = Math.max(intervalSec * 1.5, 45) * 1000;
  const offlineAfterMs = Math.max(intervalSec * 3, 180) * 1000;
  return { staleAfterMs, offlineAfterMs };
}

export function freshness(lastSeenAt: Date | null, intervalSec: number, now = Date.now()): Freshness {
  if (!lastSeenAt) return "NEVER";
  const age = now - lastSeenAt.getTime();
  const { staleAfterMs, offlineAfterMs } = freshnessWindows(intervalSec);
  if (age <= staleAfterMs) return "LIVE";
  if (age <= offlineAfterMs) return "STALE";
  return "OFFLINE";
}

export function effectiveStatus(input: StatusInput, now = Date.now()): EffectiveStatus {
  if (input.maintenanceMode) return "MAINTENANCE";
  const f = freshness(input.lastSeenAt, input.heartbeatIntervalSec, now);
  if (f === "OFFLINE" || f === "NEVER") return "OFFLINE";
  const m = input.latest;
  if ((input.openCriticalAlerts ?? 0) > 0) return "CRITICAL";
  if (!m) return "ONLINE";
  if (m.cpuPercent >= THRESHOLDS.cpu.crit || m.memoryPercent >= THRESHOLDS.memory.crit || m.diskPercent >= THRESHOLDS.disk.crit)
    return "CRITICAL";
  if (m.cpuPercent >= THRESHOLDS.cpu.warn || m.memoryPercent >= THRESHOLDS.memory.warn || m.diskPercent >= THRESHOLDS.disk.warn)
    return "WARNING";
  return "ONLINE";
}

/**
 * Health score 0-100. Starts at 100 and subtracts weighted penalties for
 * resource pressure, staleness and open alerts. Offline devices score 0.
 */
export function healthScore(input: StatusInput, now = Date.now()): number {
  const f = freshness(input.lastSeenAt, input.heartbeatIntervalSec, now);
  if (f === "OFFLINE" || f === "NEVER") return 0;
  let score = 100;
  const m = input.latest;
  if (m) {
    score -= pressurePenalty(m.cpuPercent, 70, 30);
    score -= pressurePenalty(m.memoryPercent, 75, 25);
    score -= pressurePenalty(m.diskPercent, 80, 30);
  }
  if (f === "STALE") score -= 15;
  score -= Math.min(30, (input.openCriticalAlerts ?? 0) * 15);
  return Math.max(0, Math.min(100, Math.round(score)));
}

/** Linear penalty from `from`% up to 100%, capped at `max` points. */
function pressurePenalty(value: number, from: number, max: number) {
  if (value <= from) return 0;
  return ((Math.min(value, 100) - from) / (100 - from)) * max;
}

export const STATUS_LABEL: Record<EffectiveStatus, string> = {
  ONLINE: "Online",
  OFFLINE: "Offline",
  WARNING: "Warning",
  CRITICAL: "Critical",
  MAINTENANCE: "Maintenance",
};

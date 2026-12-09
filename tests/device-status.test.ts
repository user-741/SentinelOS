import { describe, expect, it } from "vitest";
import { effectiveStatus, freshness, healthScore, type StatusInput } from "@/lib/device-status";

const NOW = new Date("2026-12-09T12:00:00Z").getTime();
const ago = (s: number) => new Date(NOW - s * 1000);
const base = (over: Partial<StatusInput> = {}): StatusInput => ({
  lastSeenAt: ago(10),
  heartbeatIntervalSec: 60,
  maintenanceMode: false,
  latest: { cpuPercent: 20, memoryPercent: 40, diskPercent: 50, collectedAt: ago(10) },
  ...over,
});

describe("freshness", () => {
  it("is LIVE within 1.5 heartbeats", () => expect(freshness(ago(80), 60, NOW)).toBe("LIVE"));
  it("is STALE between 1.5 and 3 heartbeats", () => expect(freshness(ago(120), 60, NOW)).toBe("STALE"));
  it("is OFFLINE after 3 heartbeats", () => expect(freshness(ago(200), 60, NOW)).toBe("OFFLINE"));
  it("uses a 3 minute floor for offline on short intervals", () => expect(freshness(ago(120), 10, NOW)).toBe("STALE"));
  it("reports NEVER when the device has not checked in", () => expect(freshness(null, 60, NOW)).toBe("NEVER"));
});

describe("effectiveStatus", () => {
  it("is ONLINE for a healthy reporting device", () => expect(effectiveStatus(base(), NOW)).toBe("ONLINE"));
  it("maintenance overrides everything", () =>
    expect(effectiveStatus(base({ maintenanceMode: true, lastSeenAt: ago(99999) }), NOW)).toBe("MAINTENANCE"));
  it("is OFFLINE when heartbeats stop, even with bad last metrics", () =>
    expect(effectiveStatus(base({ lastSeenAt: ago(600), latest: { cpuPercent: 99, memoryPercent: 99, diskPercent: 99, collectedAt: ago(600) } }), NOW)).toBe("OFFLINE"));
  it("is WARNING at 85% CPU", () => expect(effectiveStatus(base({ latest: { cpuPercent: 86, memoryPercent: 40, diskPercent: 50, collectedAt: ago(5) } }), NOW)).toBe("WARNING"));
  it("is CRITICAL at 95% disk", () => expect(effectiveStatus(base({ latest: { cpuPercent: 10, memoryPercent: 40, diskPercent: 95.5, collectedAt: ago(5) } }), NOW)).toBe("CRITICAL"));
  it("is CRITICAL with an open critical alert", () => expect(effectiveStatus(base({ openCriticalAlerts: 1 }), NOW)).toBe("CRITICAL"));
  it("is ONLINE when reporting without metrics yet", () => expect(effectiveStatus(base({ latest: null }), NOW)).toBe("ONLINE"));
});

describe("healthScore", () => {
  it("is 100 for an idle healthy device", () => expect(healthScore(base(), NOW)).toBe(100));
  it("is 0 for an offline device", () => expect(healthScore(base({ lastSeenAt: ago(1000) }), NOW)).toBe(0));
  it("drops with resource pressure and stays within 0-100", () => {
    const s = healthScore(base({ latest: { cpuPercent: 100, memoryPercent: 100, diskPercent: 100, collectedAt: ago(5) }, openCriticalAlerts: 5 }), NOW);
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThan(20);
  });
  it("penalises stale data", () => expect(healthScore(base({ lastSeenAt: ago(120) }), NOW)).toBe(85));
});

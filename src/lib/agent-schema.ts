import { z } from "zod";

/** PowerShell turns one-item arrays into plain values; accept both. */
const arr = <T extends z.ZodTypeAny>(item: T, max: number) =>
  z.preprocess((v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(item).max(max));

const str = (max: number) => z.string().trim().max(max);
const optStr = (max: number) => z.preprocess((v) => (v === "" || v === null ? undefined : v), str(max).optional());
const pct = z.coerce.number().min(0).max(100);
const bytes = z.coerce.number().min(0).max(1e16);

export const agentIdSchema = z.string().regex(/^[0-9a-fA-F-]{36}$/, "Agent ID must be a GUID");

export const factsSchema = z.object({
  hostname: str(255).min(1),
  osName: str(120).min(1),
  osVersion: str(60).min(1),
  osBuild: optStr(60),
  manufacturer: optStr(120),
  model: optStr(120),
  serialNumber: optStr(120),
  cpuModel: optStr(160),
  cpuCores: z.coerce.number().int().min(1).max(1024).optional(),
  totalRamBytes: bytes.optional(),
  totalDiskBytes: bytes.optional(),
  freeDiskBytes: bytes.optional(),
  ipAddress: optStr(64),
  macAddress: optStr(32),
  addresses: arr(z.object({ ip: z.string().regex(/^\d{1,3}(\.\d{1,3}){3}$/), iface: optStr(120) }), 16).optional(),
  vpnName: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().trim().max(253).regex(/^[A-Za-z0-9.-]+$/).optional()),
  /** windows | linux | macos. Windows agents before 0.6 don't send it. */
  platform: z.enum(["windows", "linux", "macos"]).optional(),
  uptimeSec: z.coerce.number().int().min(0).max(1e9).optional(),
});

export const metricsSchema = z.object({
  cpuPercent: pct,
  memoryPercent: pct,
  memoryUsedBytes: bytes.optional(),
  diskPercent: pct,
  diskFreeBytes: bytes.optional(),
  netInBytesPerSec: bytes.optional(),
  netOutBytesPerSec: bytes.optional(),
  processCount: z.coerce.number().int().min(0).max(100000).optional(),
});

export const inventorySchema = z.object({
  applications: arr(z.object({ name: str(300).min(1), version: optStr(100), publisher: optStr(200), installDate: optStr(16) }), 3000).optional(),
  services: arr(z.object({ name: str(200).min(1), displayName: str(300), state: str(30), startType: str(30) }), 1500).optional(),
  processes: arr(
    z.object({ pid: z.coerce.number().int().min(0), name: str(260).min(1), cpuPercent: z.coerce.number().min(0).max(100000), memoryBytes: bytes, user: optStr(120) }),
    200
  ).optional(),
  networkInterfaces: arr(
    z.object({
      name: str(200).min(1),
      macAddress: optStr(32),
      ipv4: arr(str(64), 32).optional(),
      ipv6: arr(str(64), 32).optional(),
      gateway: optStr(64),
      dnsServers: arr(str(64), 16).optional(),
      isUp: z.coerce.boolean().optional(),
      speedMbps: z.coerce.number().int().min(0).max(1e7).optional(),
    }),
    48
  ).optional(),
  events: arr(
    z.object({
      occurredAt: z.coerce.date(),
      source: str(200).min(1),
      eventId: z.coerce.number().int().optional(),
      level: z.enum(["INFO", "WARNING", "ERROR", "CRITICAL"]),
      message: str(2000),
    }),
    200
  ).optional(),
});

const tri = z.preprocess((v) => (v === null || v === undefined || v === "" ? null : v), z.coerce.boolean().nullable());
const optNum = z.preprocess((v) => (v === null || v === undefined || v === "" ? null : v), z.coerce.number().nullable());

export const postureSchema = z.object({
  defender: z.object({ antivirusEnabled: tri, realTimeProtection: tri, signatureAgeDays: optNum, quickScanAgeDays: optNum }).partial().optional(),
  firewall: z.object({ domain: tri, private: tri, public: tri }).partial().optional(),
  bitlocker: z.object({ protection: z.enum(["On", "Off", "Unknown"]).catch("Unknown") }).partial().optional(),
  updates: z.object({ lastInstalledAt: z.coerce.date().nullable().optional(), lastInstalledKb: optStr(40), rebootRequired: tri }).partial().optional(),
  remoteDesktop: z.object({ enabled: tri, nla: tri, port: optNum }).partial().optional(),
  threats: arr(z.object({ id: optStr(40), name: optStr(200), detectedAt: z.coerce.date().nullable().optional(), status: optNum, resources: arr(z.string().max(500), 5).optional() }), 30).optional(),
  localAdmins: arr(z.object({ name: optStr(200), kind: optStr(40), source: optStr(40) }), 100).optional(),
  directory: z.object({ joined: tri, domain: optStr(200), adTools: tri }).partial().optional(),
});
export type Posture = z.infer<typeof postureSchema>;

export const enrollSchema = z.object({
  token: z.string().regex(/^set_[A-Za-z0-9_-]{20,80}$/),
  agentId: agentIdSchema,
  agentVersion: str(20),
  facts: factsSchema,
});

export const checkinSchema = z.object({
  agentVersion: str(20),
  facts: factsSchema,
  metrics: metricsSchema,
  inventory: inventorySchema.optional(),
  posture: postureSchema.optional(),
  agentHealth: z
    .object({
      lastRunMs: optNum,
      errors24h: optNum,
      lastError: optStr(400),
      lastErrorAt: z.coerce.date().nullable().optional(),
      watchdogTask: tri,
      repairs: arr(z.object({ at: z.coerce.date(), what: str(300) }), 20).optional(),
      psVersion: optStr(40),
      backgroundJobs: optNum,
      /** Agent protection (Windows): whether it's on, and why locking failed if it did. */
      protection: z.object({ on: tri, error: optStr(400) }).partial().optional(),
      /** Tampering the agent found and undid since the last check-in. */
      /** Unsigned code the agent refused in the last 24 hours. */
      signatureError: optStr(400),
      tamper: arr(z.object({ at: z.coerce.date(), what: str(300) }), 20).optional(),
      /** Set while the PC is isolated: when it started (or "unknown"). */
      isolatedSince: z.preprocess((v) => (v === "" ? null : v), z.string().max(40).nullable().optional()),
    })
    .partial()
    .optional(),
});

export type Inventory = z.infer<typeof inventorySchema>;

/** Windows services whose stopping should raise an alert when they are set to start automatically. */
export const CRITICAL_SERVICES = new Set(["WinDefend", "mpssvc", "EventLog", "Dnscache", "LanmanWorkstation", "Winmgmt", "CryptSvc", "BFE", "RpcSs"]);

export function mapServiceState(s: string): "RUNNING" | "STOPPED" | "PAUSED" | "START_PENDING" | "STOP_PENDING" | "UNKNOWN" {
  switch (s.replace(/\s/g, "").toLowerCase()) {
    case "running":
      return "RUNNING";
    case "stopped":
      return "STOPPED";
    case "paused":
      return "PAUSED";
    case "startpending":
      return "START_PENDING";
    case "stoppending":
      return "STOP_PENDING";
    default:
      return "UNKNOWN";
  }
}

/** Registry InstallDate is usually yyyymmdd. */
export function parseInstallDate(v?: string): Date | null {
  if (!v || !/^\d{8}$/.test(v)) return null;
  const d = new Date(Date.UTC(+v.slice(0, 4), +v.slice(4, 6) - 1, +v.slice(6, 8)));
  return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1990 ? null : d;
}

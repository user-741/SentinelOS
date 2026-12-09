/**
 * The "What changed?" timeline. Each check-in is compared with what the device reported
 * before, and every difference becomes a DeviceChange row. Pure functions, so they can be
 * unit-tested without a database.
 */
import type { PostureReport } from "@/lib/posture";

export type ChangeCategory = "SOFTWARE" | "SERVICE" | "SYSTEM" | "SECURITY" | "NETWORK";
export type Change = { category: ChangeCategory; kind: string; subject: string; before?: string | null; after?: string | null };

/** Never record more than this many changes from one check-in (protects against a bad report). */
export const MAX_CHANGES_PER_CHECKIN = 300;

type App = { name: string; version?: string | null };

/** Compares dotted version strings numerically ("10.2" > "9.11"). Returns <0, 0 or >0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[^0-9]+/).filter(Boolean).map(Number);
  const pb = b.split(/[^0-9]+/).filter(Boolean).map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** "updated" when the version went up, "downgraded" when it went down. */
const direction = (before: string | null, after: string | null) => {
  if (!before || !after || before.includes(",") || after.includes(",")) return "updated";
  return compareVersions(after, before) < 0 ? "downgraded" : "updated";
};

export function diffApps(before: App[], after: App[]): Change[] {
  // The first inventory is the baseline, and an empty list means the agent couldn't read it.
  if (before.length === 0 || after.length === 0) return [];
  const group = (list: App[]) => {
    const m = new Map<string, Set<string>>();
    for (const a of list) {
      const set = m.get(a.name) ?? new Set<string>();
      set.add(a.version ?? "");
      m.set(a.name, set);
    }
    return m;
  };
  const versions = (s: Set<string>) => [...s].filter(Boolean).sort().join(", ") || null;
  const a = group(before);
  const b = group(after);
  const out: Change[] = [];
  for (const [name, v] of b) {
    const old = a.get(name);
    if (!old) out.push({ category: "SOFTWARE", kind: "installed", subject: name, after: versions(v) });
    else if (versions(old) !== versions(v)) out.push({ category: "SOFTWARE", kind: direction(versions(old), versions(v)), subject: name, before: versions(old), after: versions(v) });
  }
  for (const [name, v] of a) if (!b.has(name)) out.push({ category: "SOFTWARE", kind: "removed", subject: name, before: versions(v) });
  return out;
}

type Svc = { name: string; displayName?: string | null; startType?: string | null };

export function diffServices(before: Svc[], after: Svc[]): Change[] {
  if (before.length === 0 || after.length === 0) return [];
  const a = new Map(before.map((s) => [s.name, s]));
  const b = new Map(after.map((s) => [s.name, s]));
  const label = (s: Svc) => (s.displayName && s.displayName !== s.name ? `${s.displayName} (${s.name})` : s.name);
  const out: Change[] = [];
  for (const [name, s] of b) {
    const old = a.get(name);
    if (!old) out.push({ category: "SERVICE", kind: "added", subject: label(s), after: s.startType ?? null });
    else if ((old.startType ?? "") !== (s.startType ?? "")) out.push({ category: "SERVICE", kind: "startup_changed", subject: label(s), before: old.startType ?? null, after: s.startType ?? null });
  }
  for (const [name, s] of a) if (!b.has(name)) out.push({ category: "SERVICE", kind: "removed", subject: label(s), before: s.startType ?? null });
  return out;
}

export type DeviceFacts = {
  hostname?: string | null;
  osVersion?: string | null;
  osBuild?: string | null;
  totalRamBytes?: bigint | number | null;
  totalDiskBytes?: bigint | number | null;
  ipAddress?: string | null;
};

const gb = (n?: bigint | number | null) => (n === null || n === undefined ? null : `${(Number(n) / 1024 ** 3).toFixed(0)} GB`);

/** Compares device facts. Returns nothing for a device's first check-in. */
export function diffFacts(before: DeviceFacts | null, after: DeviceFacts): Change[] {
  if (!before) return [];
  const out: Change[] = [];
  const same = (x: unknown, y: unknown) => (x ?? null) === (y ?? null) || x === undefined || y === undefined;
  if (!same(before.hostname, after.hostname)) out.push({ category: "SYSTEM", kind: "changed", subject: "Computer name", before: before.hostname, after: after.hostname });
  const ver = (f: DeviceFacts) => [f.osVersion, f.osBuild].filter(Boolean).join(" build ") || null;
  if (before.osBuild && after.osBuild && before.osBuild !== after.osBuild) out.push({ category: "SYSTEM", kind: direction(before.osBuild, after.osBuild), subject: "Windows", before: ver(before), after: ver(after) });
  const ramA = gb(before.totalRamBytes), ramB = gb(after.totalRamBytes);
  if (ramA && ramB && ramA !== ramB) out.push({ category: "SYSTEM", kind: "changed", subject: "Installed memory", before: ramA, after: ramB });
  const diskA = gb(before.totalDiskBytes), diskB = gb(after.totalDiskBytes);
  if (diskA && diskB && diskA !== diskB) out.push({ category: "SYSTEM", kind: "changed", subject: "System drive size", before: diskA, after: diskB });
  if (before.ipAddress && after.ipAddress && before.ipAddress !== after.ipAddress) out.push({ category: "NETWORK", kind: "changed", subject: "IP address", before: before.ipAddress, after: after.ipAddress });
  return out;
}

const onOff = (subject: string, x: boolean | null | undefined, y: boolean | null | undefined): Change[] =>
  typeof x === "boolean" && typeof y === "boolean" && x !== y
    ? [{ category: "SECURITY", kind: y ? "turned_on" : "turned_off", subject, before: x ? "On" : "Off", after: y ? "On" : "Off" }]
    : [];

/** Compares two security reports. Returns nothing if either is missing. */
export function diffPosture(before: PostureReport | null | undefined, after: PostureReport | null | undefined): Change[] {
  if (!before || !after) return [];
  const out: Change[] = [
    ...onOff("Antivirus", before.defender?.antivirusEnabled, after.defender?.antivirusEnabled),
    ...onOff("Real-time protection", before.defender?.realTimeProtection, after.defender?.realTimeProtection),
    ...onOff("Firewall (Domain)", before.firewall?.domain, after.firewall?.domain),
    ...onOff("Firewall (Private)", before.firewall?.private, after.firewall?.private),
    ...onOff("Firewall (Public)", before.firewall?.public, after.firewall?.public),
  ];
  const bl = (v?: string) => (v === "On" ? true : v === "Off" ? false : null);
  out.push(...onOff("BitLocker", bl(before.bitlocker?.protection), bl(after.bitlocker?.protection)));
  out.push(...onOff("Remote Desktop", before.remoteDesktop?.enabled, after.remoteDesktop?.enabled));
  const kbA = before.updates?.lastInstalledKb, kbB = after.updates?.lastInstalledKb;
  if (kbB && kbA !== kbB) out.push({ category: "SYSTEM", kind: "installed", subject: `Windows update ${kbB}` });
  return out;
}

/** Which kinds of change usually explain each kind of alert. Used to mark changes as "Likely related". */
const RELEVANT: Record<string, ChangeCategory[]> = {
  HIGH_CPU: ["SOFTWARE", "SERVICE", "SYSTEM"],
  HIGH_MEMORY: ["SOFTWARE", "SERVICE", "SYSTEM"],
  LOW_DISK: ["SOFTWARE", "SYSTEM"],
  SERVICE_STOPPED: ["SERVICE", "SOFTWARE", "SYSTEM", "SECURITY"],
  DEVICE_OFFLINE: ["NETWORK", "SYSTEM", "SECURITY", "SOFTWARE"],
  AGENT_SILENT: ["NETWORK", "SYSTEM", "SECURITY", "SOFTWARE"],
  NETWORK: ["NETWORK", "SECURITY", "SOFTWARE", "SERVICE"],
  DNS: ["NETWORK", "SECURITY", "SOFTWARE"],
};

/** Hours before an alert to look for changes that might explain it. */
export const LOOKBACK_HOURS = 24;

/** How close to the alert a change must be to count as "Likely related" (unless it names the alerting item). */
export const LIKELY_WITHIN_HOURS = 6;
/** Never mark more than this many changes as likely, so the label stays meaningful. */
export const MAX_LIKELY = 3;

/**
 * Orders the changes before an alert so the likeliest causes come first:
 * a change to the exact thing that's alerting, then relevant categories, then the most recent.
 * "Likely related" means: names the alerting item, or is the most relevant kind of change
 * and happened within a few hours of the alert. At most MAX_LIKELY are marked.
 */
export function rankChanges<T extends { category: ChangeCategory; subject: string; detectedAt: Date }>(
  alert: { type: string; title: string; detectedAt?: Date },
  changes: T[],
): (T & { likely: boolean })[] {
  const cats = RELEVANT[alert.type] ?? [];
  const title = alert.title.toLowerCase();
  const at = (alert.detectedAt ?? new Date()).getTime();
  const exact = (c: T) => {
    const full = c.subject.toLowerCase();
    const name = full.replace(/\s*\(.*\)$/, "");
    const inner = /\(([^)]+)\)$/.exec(full)?.[1];
    return (name.length > 2 && title.includes(name)) || (!!inner && inner.length > 2 && title.includes(inner));
  };
  const score = (c: T) => {
    const cat = cats.indexOf(c.category);
    return (exact(c) ? 100 : 0) + (cat === -1 ? 0 : 40 - cat * 10);
  };
  const sorted = [...changes].sort((x, y) => score(y) - score(x) || y.detectedAt.getTime() - x.detectedAt.getTime());
  let marked = 0;
  return sorted.map((c) => {
    const close = at - c.detectedAt.getTime() <= LIKELY_WITHIN_HOURS * 3_600_000;
    const likely = marked < MAX_LIKELY && (exact(c) || (cats[0] === c.category && close));
    if (likely) marked++;
    return { ...c, likely };
  });
}

const KIND_TEXT: Record<string, string> = {
  installed: "installed",
  removed: "removed",
  updated: "updated",
  downgraded: "downgraded",
  added: "added",
  startup_changed: "startup type changed",
  changed: "changed",
  turned_on: "turned on",
  turned_off: "turned off",
};

/** One-line plain description, e.g. "Google Chrome updated (120.0 to 121.0)". */
export function describeChange(c: { kind: string; subject: string; before?: string | null; after?: string | null }): string {
  const verb = KIND_TEXT[c.kind] ?? c.kind;
  if (c.kind === "turned_on" || c.kind === "turned_off") return `${c.subject} ${verb}`;
  const detail = c.before && c.after ? ` (${c.before} to ${c.after})` : c.after ? ` (${c.after})` : c.before ? ` (was ${c.before})` : "";
  return `${c.subject} ${verb}${detail}`;
}

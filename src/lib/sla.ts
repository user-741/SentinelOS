/**
 * Ticket SLAs: how quickly a technician should first respond and resolve, per priority.
 * Pure functions, so they can be tested and used on both server and client.
 */
export type Priority = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export const PRIORITIES: Priority[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];

export type SlaTargets = Record<Priority, { responseMinutes: number; resolveMinutes: number }>;
/** Working hours the clock runs in. Null means around the clock. Days: 0 = Sunday ... 6 = Saturday. */
export type BusinessHours = { days: number[]; start: string; end: string } | null;
export type SlaPolicy = { enabled: boolean; targets: SlaTargets; hours: BusinessHours };

export const DEFAULT_SLA: SlaPolicy = {
  enabled: true,
  targets: {
    CRITICAL: { responseMinutes: 30, resolveMinutes: 4 * 60 },
    HIGH: { responseMinutes: 60, resolveMinutes: 8 * 60 },
    MEDIUM: { responseMinutes: 4 * 60, resolveMinutes: 3 * 8 * 60 },
    LOW: { responseMinutes: 8 * 60, resolveMinutes: 5 * 8 * 60 },
  },
  hours: { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" },
};

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

export function validHours(h: BusinessHours): h is NonNullable<BusinessHours> {
  return !!h && h.days.length > 0 && /^\d{2}:\d{2}$/.test(h.start) && /^\d{2}:\d{2}$/.test(h.end) && toMin(h.end) > toMin(h.start);
}

/** Adds working minutes to a time. Uses the server's local time zone, which is the office's for the desktop app. */
export function addWorkingMinutes(from: Date, minutes: number, hours: BusinessHours): Date {
  if (!validHours(hours)) return new Date(from.getTime() + minutes * 60_000);
  const start = toMin(hours.start);
  const end = toMin(hours.end);
  let t = new Date(from.getTime());
  let left = minutes;
  for (let guard = 0; guard < 4000; guard++) {
    const dayStart = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    const minuteOfDay = (t.getTime() - dayStart.getTime()) / 60_000;
    const working = hours.days.includes(t.getDay());
    if (!working || minuteOfDay >= end) {
      t = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1, 0, start);
      continue;
    }
    if (minuteOfDay < start) {
      t = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate(), 0, start);
      continue;
    }
    const available = end - minuteOfDay;
    if (left <= available) return new Date(t.getTime() + left * 60_000);
    left -= available;
    t = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1, 0, start);
  }
  return t;
}

/** Working minutes between two times (0 if `to` is earlier). */
export function workingMinutesBetween(from: Date, to: Date, hours: BusinessHours): number {
  if (to <= from) return 0;
  if (!validHours(hours)) return (to.getTime() - from.getTime()) / 60_000;
  let lo = 0;
  let hi = Math.ceil((to.getTime() - from.getTime()) / 60_000);
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2);
    if (addWorkingMinutes(from, mid, hours) <= to) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function dueDates(createdAt: Date, priority: Priority, policy: SlaPolicy) {
  if (!policy.enabled) return { responseDueAt: null, resolveDueAt: null };
  const t = policy.targets[priority];
  return { responseDueAt: addWorkingMinutes(createdAt, t.responseMinutes, policy.hours), resolveDueAt: addWorkingMinutes(createdAt, t.resolveMinutes, policy.hours) };
}

/** When a paused ticket resumes, moves each due time later by the working time it was paused. */
export function resumeDueDates(t: { responseDueAt: Date | null; resolveDueAt: Date | null; slaPausedAt: Date | null }, now: Date, hours: BusinessHours) {
  if (!t.slaPausedAt) return { responseDueAt: t.responseDueAt, resolveDueAt: t.resolveDueAt };
  const shift = (due: Date | null) => (due ? addWorkingMinutes(now, workingMinutesBetween(t.slaPausedAt!, due, hours), hours) : null);
  return { responseDueAt: shift(t.responseDueAt), resolveDueAt: shift(t.resolveDueAt) };
}

export type SlaState = "none" | "met" | "missed" | "paused" | "on_track" | "due_soon" | "overdue";
type SlaTicket = { status: string; createdAt: Date; firstResponseAt: Date | null; resolvedAt: Date | null; closedAt: Date | null; responseDueAt: Date | null; resolveDueAt: Date | null; slaPausedAt: Date | null };

function stateFor(due: Date | null, doneAt: Date | null, paused: boolean, createdAt: Date, now: Date): SlaState {
  if (!due) return "none";
  if (doneAt) return doneAt <= due ? "met" : "missed";
  if (paused) return "paused";
  if (now > due) return "overdue";
  const total = due.getTime() - createdAt.getTime();
  return due.getTime() - now.getTime() <= Math.max(15 * 60_000, total * 0.2) ? "due_soon" : "on_track";
}

export function slaState(t: SlaTicket, now = new Date()) {
  const done = t.resolvedAt ?? (t.status === "CLOSED" ? t.closedAt : null);
  const paused = !!t.slaPausedAt;
  return {
    response: stateFor(t.responseDueAt, t.firstResponseAt ?? done, paused, t.createdAt, now),
    resolve: stateFor(t.resolveDueAt, done, paused, t.createdAt, now),
  };
}

export const SLA_TEXT: Record<SlaState, string> = {
  none: "",
  met: "Met",
  missed: "Missed",
  paused: "Paused while waiting on the requester",
  on_track: "On track",
  due_soon: "Due soon",
  overdue: "Overdue",
};

export function parsePolicy(v: unknown): SlaPolicy {
  const p = v as Partial<SlaPolicy> | null;
  if (!p || typeof p !== "object" || !p.targets) return DEFAULT_SLA;
  return { enabled: p.enabled !== false, targets: { ...DEFAULT_SLA.targets, ...p.targets }, hours: p.hours === null ? null : validHours(p.hours ?? null) ? p.hours! : DEFAULT_SLA.hours };
}

/** "2 h 30 min", "3 days" for targets and remaining time. */
export function formatMinutes(m: number) {
  const a = Math.abs(Math.round(m));
  if (a < 60) return `${a} min`;
  if (a < 48 * 60) return `${Math.floor(a / 60)} h${a % 60 ? ` ${a % 60} min` : ""}`;
  return `${Math.round(a / 1440)} days`;
}

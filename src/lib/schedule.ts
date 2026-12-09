/**
 * When a scheduled automation next runs. Times are in the local time zone of the computer
 * running SentinelOS. Pure, so it can be unit-tested.
 */
export type Schedule =
  | { kind: "HOURLY"; intervalHours: number }
  | { kind: "DAILY"; timeOfDay: string }
  | { kind: "WEEKLY"; timeOfDay: string; weekdays: number[] };

/** Intervals that divide a day evenly, so runs land at the same times every day. */
export const HOUR_INTERVALS = [1, 2, 3, 4, 6, 8, 12, 24];

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const hm = (s: string) => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);
  if (!m) throw new Error(`Invalid time "${s}"`);
  return [Number(m[1]), Number(m[2])] as const;
};

/** The first run time strictly after `after`. */
export function nextRun(s: Schedule, after: Date): Date {
  if (s.kind === "HOURLY") {
    if (!HOUR_INTERVALS.includes(s.intervalHours)) throw new Error("Interval must be 1, 2, 3, 4, 6, 8, 12 or 24 hours");
    // On the hour, at hours divisible by the interval (every 6 hours = 00:00, 06:00, 12:00, 18:00).
    const d = new Date(after);
    d.setMinutes(0, 0, 0);
    do d.setHours(d.getHours() + 1);
    while (d.getHours() % s.intervalHours !== 0);
    return d;
  }
  const [H, M] = hm(s.timeOfDay);
  const days = s.kind === "WEEKLY" ? new Set(s.weekdays.filter((x) => x >= 0 && x <= 6)) : null;
  if (days && days.size === 0) throw new Error("Choose at least one day");
  for (let i = 0; i <= 8; i++) {
    const d = new Date(after.getFullYear(), after.getMonth(), after.getDate() + i, H, M, 0, 0);
    if (d <= after) continue;
    if (days && !days.has(d.getDay())) continue;
    return d;
  }
  throw new Error("No run time found");
}

/** Plain description, e.g. "Every Sunday at 03:00". */
export function describeSchedule(s: Schedule): string {
  if (s.kind === "HOURLY") return s.intervalHours === 1 ? "Every hour" : `Every ${s.intervalHours} hours`;
  if (s.kind === "DAILY") return `Every day at ${s.timeOfDay}`;
  const days = [...new Set(s.weekdays)].sort((a, b) => a - b);
  if (days.length === 7) return `Every day at ${s.timeOfDay}`;
  if (days.join() === "1,2,3,4,5") return `Weekdays at ${s.timeOfDay}`;
  return `Every ${days.map((d) => WEEKDAYS[d]).join(", ")} at ${s.timeOfDay}`;
}

/** Turns a stored workflow row into a Schedule, or null if it isn't a valid schedule. */
export function scheduleOf(w: { scheduleKind: string | null; timeOfDay: string | null; weekdays: number[]; intervalHours: number | null }): Schedule | null {
  if (w.scheduleKind === "HOURLY" && w.intervalHours) return { kind: "HOURLY", intervalHours: w.intervalHours };
  if (w.scheduleKind === "DAILY" && w.timeOfDay) return { kind: "DAILY", timeOfDay: w.timeOfDay };
  if (w.scheduleKind === "WEEKLY" && w.timeOfDay && w.weekdays.length) return { kind: "WEEKLY", timeOfDay: w.timeOfDay, weekdays: w.weekdays };
  return null;
}

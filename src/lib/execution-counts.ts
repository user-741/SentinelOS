/** Summarises command statuses for a deployment or automation run. Pure. */
export type Counts = { total: number; succeeded: number; failed: number; pending: number };

export function countStatuses(statuses: string[]): Counts {
  const c = { total: statuses.length, succeeded: 0, failed: 0, pending: 0 };
  for (const s of statuses) {
    if (s === "SUCCEEDED") c.succeeded++;
    else if (s === "QUEUED" || s === "DISPATCHED" || s === "RUNNING") c.pending++;
    else c.failed++;
  }
  return c;
}

export const statusText = (s: string) =>
  ({ QUEUED: "Waiting for the PC", DISPATCHED: "Sent to the PC", RUNNING: "Running", SUCCEEDED: "Done", FAILED: "Failed", TIMED_OUT: "Timed out", CANCELLED: "Cancelled" })[s] ?? s;

export const statusTone = (s: string): "ok" | "crit" | "info" | "neutral" => (s === "SUCCEEDED" ? "ok" : ["FAILED", "TIMED_OUT"].includes(s) ? "crit" : s === "CANCELLED" ? "neutral" : "info");

/** Ticket statuses in words a member of staff understands. */
export const STAFF_STATUS: Record<string, { label: string; tone: "info" | "warn" | "ok" | "neutral" }> = {
  OPEN: { label: "Waiting for IT", tone: "info" },
  IN_PROGRESS: { label: "IT is working on it", tone: "info" },
  ESCALATED: { label: "IT is working on it", tone: "info" },
  WAITING: { label: "IT needs a reply from you", tone: "warn" },
  RESOLVED: { label: "Fixed? Please check", tone: "ok" },
  CLOSED: { label: "Closed", tone: "neutral" },
};

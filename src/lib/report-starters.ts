import type { ReportConfig } from "@/lib/report-config";

/** Ready-made reports for common questions. */
export const STARTERS: { name: string; config: ReportConfig }[] = [
  { name: "PCs not seen for 30 days", config: { dataset: "devices", columns: ["hostname", "employee", "os", "lastSeen"], filters: [{ field: "lastSeen", op: "older_days", value: "30" }], groupBy: null, sort: { field: "lastSeen", dir: "asc" } } },
  { name: "PCs at security risk", config: { dataset: "devices", columns: ["hostname", "employee", "os", "security", "lastSeen"], filters: [{ field: "security", op: "is", value: "at_risk" }], groupBy: null, sort: { field: "hostname", dir: "asc" } } },
  { name: "PCs by Windows version", config: { dataset: "devices", columns: ["hostname", "os", "osVersion"], filters: [], groupBy: "osVersion", sort: null } },
  { name: "Tickets that missed their target", config: { dataset: "tickets", columns: ["number", "title", "priority", "requester", "assignee", "created"], filters: [{ field: "resolveSla", op: "is", value: "missed" }, { field: "created", op: "last_days", value: "30" }], groupBy: null, sort: { field: "created", dir: "desc" } } },
  { name: "Tickets by department", config: { dataset: "tickets", columns: ["number", "title", "department"], filters: [{ field: "created", op: "last_days", value: "90" }], groupBy: "department", sort: null } },
  { name: "Most installed apps", config: { dataset: "software", columns: ["name", "publisher", "device"], filters: [], groupBy: "name", sort: null } },
  { name: "Missing security updates by PC", config: { dataset: "updates", columns: ["device", "kb", "title"], filters: [{ field: "security", op: "true", value: "" }], groupBy: "device", sort: null } },
  { name: "Alerts this week by type", config: { dataset: "alerts", columns: ["title", "type", "device", "detected"], filters: [{ field: "detected", op: "last_days", value: "7" }], groupBy: "type", sort: null } },
];

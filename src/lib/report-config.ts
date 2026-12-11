/**
 * Report builder: datasets, their fields, filters and grouping. Shared by the server (to run a report)
 * and the browser (to build one). Pure.
 */
import { z } from "zod";

export type FieldType = "text" | "number" | "date" | "bool" | "choice";
export type FieldDef = { key: string; label: string; type: FieldType; choices?: string[] };
export type DatasetDef = { key: Dataset; label: string; noun: string; fields: FieldDef[]; defaultColumns: string[] };
export type Dataset = "devices" | "alerts" | "tickets" | "software" | "updates" | "changes";

const SEVERITY = ["INFO", "WARNING", "CRITICAL"];
export const DATASETS: DatasetDef[] = [
  {
    key: "devices",
    label: "PCs",
    noun: "PC",
    defaultColumns: ["hostname", "os", "model", "employee", "status", "lastSeen"],
    fields: [
      { key: "hostname", label: "Name", type: "text" },
      { key: "os", label: "Operating system", type: "text" },
      { key: "osVersion", label: "Version", type: "text" },
      { key: "platform", label: "Platform", type: "choice", choices: ["windows", "linux", "macos"] },
      { key: "manufacturer", label: "Manufacturer", type: "text" },
      { key: "model", label: "Model", type: "text" },
      { key: "serial", label: "Serial number", type: "text" },
      { key: "group", label: "Group", type: "text" },
      { key: "employee", label: "Employee", type: "text" },
      { key: "department", label: "Department", type: "text" },
      { key: "status", label: "Status", type: "choice", choices: ["ONLINE", "WARNING", "CRITICAL", "OFFLINE", "MAINTENANCE"] },
      { key: "security", label: "Security", type: "choice", choices: ["compliant", "at_risk", "unknown"] },
      { key: "isolated", label: "Isolated", type: "bool" },
      { key: "ramGb", label: "Memory (GB)", type: "number" },
      { key: "diskGb", label: "Disk (GB)", type: "number" },
      { key: "freeGb", label: "Free disk (GB)", type: "number" },
      { key: "ip", label: "IP address", type: "text" },
      { key: "agentVersion", label: "Agent version", type: "text" },
      { key: "enrolled", label: "Added", type: "date" },
      { key: "lastSeen", label: "Last check-in", type: "date" },
    ],
  },
  {
    key: "alerts",
    label: "Alerts",
    noun: "alert",
    defaultColumns: ["title", "severity", "status", "device", "detected"],
    fields: [
      { key: "title", label: "Alert", type: "text" },
      { key: "type", label: "Type", type: "choice", choices: ["HIGH_CPU", "HIGH_MEMORY", "LOW_DISK", "DEVICE_OFFLINE", "SERVICE_STOPPED", "DEFENDER_THREAT", "SECURITY_OFF", "AGENT_PROBLEM", "REMOTE_TOOL", "AGENT_SILENT", "NETWORK", "DNS", "OTHER"] },
      { key: "severity", label: "Severity", type: "choice", choices: SEVERITY },
      { key: "status", label: "Status", type: "choice", choices: ["OPEN", "ACKNOWLEDGED", "RESOLVED"] },
      { key: "device", label: "PC", type: "text" },
      { key: "assignee", label: "Assigned to", type: "text" },
      { key: "occurrences", label: "Times seen", type: "number" },
      { key: "detected", label: "First seen", type: "date" },
      { key: "resolved", label: "Resolved", type: "date" },
      { key: "hoursOpen", label: "Hours open", type: "number" },
    ],
  },
  {
    key: "tickets",
    label: "Tickets",
    noun: "ticket",
    defaultColumns: ["number", "title", "status", "priority", "requester", "assignee", "created"],
    fields: [
      { key: "number", label: "Number", type: "number" },
      { key: "title", label: "Title", type: "text" },
      { key: "status", label: "Status", type: "choice", choices: ["OPEN", "IN_PROGRESS", "WAITING", "ESCALATED", "RESOLVED", "CLOSED"] },
      { key: "priority", label: "Priority", type: "choice", choices: ["LOW", "MEDIUM", "HIGH", "CRITICAL"] },
      { key: "source", label: "Came from", type: "choice", choices: ["CONSOLE", "PORTAL", "EMAIL", "ALERT", "AUTOMATION"] },
      { key: "requester", label: "For", type: "text" },
      { key: "department", label: "Department", type: "text" },
      { key: "assignee", label: "Assigned to", type: "text" },
      { key: "device", label: "PC", type: "text" },
      { key: "created", label: "Opened", type: "date" },
      { key: "resolved", label: "Resolved", type: "date" },
      { key: "hoursToResolve", label: "Hours to resolve", type: "number" },
      { key: "responseSla", label: "Response target", type: "choice", choices: ["met", "missed", "open", "none"] },
      { key: "resolveSla", label: "Resolve target", type: "choice", choices: ["met", "missed", "open", "none"] },
    ],
  },
  {
    key: "software",
    label: "Installed software",
    noun: "install",
    defaultColumns: ["name", "version", "publisher", "device"],
    fields: [
      { key: "name", label: "App", type: "text" },
      { key: "version", label: "Version", type: "text" },
      { key: "publisher", label: "Publisher", type: "text" },
      { key: "device", label: "PC", type: "text" },
      { key: "installed", label: "Installed", type: "date" },
    ],
  },
  {
    key: "updates",
    label: "Missing updates",
    noun: "missing update",
    defaultColumns: ["kb", "title", "severity", "security", "device"],
    fields: [
      { key: "kb", label: "KB", type: "text" },
      { key: "title", label: "Update", type: "text" },
      { key: "severity", label: "Severity", type: "text" },
      { key: "category", label: "Category", type: "text" },
      { key: "security", label: "Security update", type: "bool" },
      { key: "device", label: "PC", type: "text" },
      { key: "detected", label: "Found", type: "date" },
    ],
  },
  {
    key: "changes",
    label: "Changes on PCs",
    noun: "change",
    defaultColumns: ["detected", "device", "category", "kind", "subject"],
    fields: [
      { key: "detected", label: "When", type: "date" },
      { key: "device", label: "PC", type: "text" },
      { key: "category", label: "What changed", type: "choice", choices: ["SOFTWARE", "SERVICE", "SYSTEM", "SECURITY", "NETWORK"] },
      { key: "kind", label: "Change", type: "text" },
      { key: "subject", label: "Item", type: "text" },
      { key: "before", label: "Before", type: "text" },
      { key: "after", label: "After", type: "text" },
    ],
  },
];

export const datasetDef = (k: string) => DATASETS.find((d) => d.key === k);

export const OPS: Record<FieldType, { op: string; label: string }[]> = {
  text: [
    { op: "contains", label: "contains" },
    { op: "is", label: "is" },
    { op: "not_contains", label: "doesn't contain" },
    { op: "empty", label: "is empty" },
    { op: "not_empty", label: "isn't empty" },
  ],
  number: [
    { op: "gte", label: "at least" },
    { op: "lte", label: "at most" },
    { op: "is", label: "is" },
  ],
  date: [
    { op: "last_days", label: "in the last (days)" },
    { op: "older_days", label: "more than (days) ago" },
    { op: "empty", label: "never" },
  ],
  bool: [
    { op: "true", label: "yes" },
    { op: "false", label: "no" },
  ],
  choice: [
    { op: "is", label: "is" },
    { op: "not", label: "isn't" },
  ],
};

export const reportConfigSchema = z
  .object({
    dataset: z.enum(["devices", "alerts", "tickets", "software", "updates", "changes"]),
    columns: z.array(z.string().max(40)).min(1).max(20),
    filters: z.array(z.object({ field: z.string().max(40), op: z.string().max(20), value: z.string().max(200).default("") })).max(10).default([]),
    groupBy: z.string().max(40).nullable().default(null),
    sort: z.object({ field: z.string().max(40), dir: z.enum(["asc", "desc"]) }).nullable().default(null),
  })
  .strict()
  .superRefine((c, ctx) => {
    const d = datasetDef(c.dataset)!;
    const keys = new Set(d.fields.map((f) => f.key));
    for (const col of c.columns) if (!keys.has(col)) ctx.addIssue({ code: "custom", message: `Unknown column "${col}"` });
    for (const f of c.filters) {
      const def = d.fields.find((x) => x.key === f.field);
      if (!def) ctx.addIssue({ code: "custom", message: `Unknown filter "${f.field}"` });
      else if (!OPS[def.type].some((o) => o.op === f.op)) ctx.addIssue({ code: "custom", message: `"${f.op}" doesn't work with ${def.label}` });
    }
    if (c.groupBy && !keys.has(c.groupBy)) ctx.addIssue({ code: "custom", message: `Can't group by "${c.groupBy}"` });
    if (c.sort && !keys.has(c.sort.field)) ctx.addIssue({ code: "custom", message: `Can't sort by "${c.sort.field}"` });
  });
export type ReportConfig = z.infer<typeof reportConfigSchema>;
export type Row = Record<string, string | number | boolean | Date | null>;

/** Applies the filters to rows (already narrowed by the database where possible). */
export function matches(row: Row, filters: ReportConfig["filters"], fields: FieldDef[], now = Date.now()): boolean {
  for (const f of filters) {
    const def = fields.find((x) => x.key === f.field);
    if (!def) continue;
    const v = row[f.field];
    const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
    const want = f.value.trim().toLowerCase();
    switch (f.op) {
      case "contains":
        if (!s.toLowerCase().includes(want)) return false;
        break;
      case "not_contains":
        if (s.toLowerCase().includes(want)) return false;
        break;
      case "is":
        if (def.type === "number" ? Number(v) !== Number(f.value) : s.toLowerCase() !== want) return false;
        break;
      case "not":
        if (s.toLowerCase() === want) return false;
        break;
      case "empty":
        if (s !== "") return false;
        break;
      case "not_empty":
        if (s === "") return false;
        break;
      case "gte":
        if (v === null || Number(v) < Number(f.value)) return false;
        break;
      case "lte":
        if (v === null || Number(v) > Number(f.value)) return false;
        break;
      case "true":
        if (v !== true) return false;
        break;
      case "false":
        if (v === true) return false;
        break;
      case "last_days":
        if (!(v instanceof Date) || now - v.getTime() > Number(f.value) * 86_400_000) return false;
        break;
      case "older_days":
        if (!(v instanceof Date) || now - v.getTime() <= Number(f.value) * 86_400_000) return false;
        break;
    }
  }
  return true;
}

export function sortRows(rows: Row[], sort: ReportConfig["sort"]) {
  if (!sort) return rows;
  const dir = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = a[sort.field];
    const y = b[sort.field];
    if (x === y) return 0;
    if (x === null || x === undefined || x === "") return 1;
    if (y === null || y === undefined || y === "") return -1;
    return (x instanceof Date && y instanceof Date ? x.getTime() - y.getTime() : typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
  });
}

/** Counts rows per value of one field, biggest first. */
export function groupCounts(rows: Row[], field: string) {
  const m = new Map<string, number>();
  for (const r of rows) {
    const v = r[field];
    const k = v === null || v === undefined || v === "" ? "(none)" : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

export function cellText(v: Row[string]): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().replace("T", " ").slice(0, 16);
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v);
}

const CHOICE_LABEL: Record<string, string> = { at_risk: "At risk", compliant: "Passing", unknown: "Not reported", windows: "Windows", macos: "Mac", linux: "Linux", HIGH_CPU: "High CPU", LOW_DISK: "Low disk", DNS: "DNS" };

/** Readable text for a cell: choice codes like OFFLINE or at_risk become "Offline" and "At risk". */
export function cellLabel(v: Row[string], type?: FieldType): string {
  const t = cellText(v);
  if (type !== "choice" || !t) return t;
  if (CHOICE_LABEL[t]) return CHOICE_LABEL[t];
  const s = t.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

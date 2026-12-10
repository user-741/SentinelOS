import { describe, expect, it } from "vitest";
import { DATASETS, groupCounts, matches, reportConfigSchema, sortRows, cellText } from "@/lib/report-config";
import { STARTERS } from "@/lib/report-starters";

const fields = DATASETS.find((d) => d.key === "devices")!.fields;
const now = new Date("2026-12-11T00:00:00Z").getTime();
const rows = [
  { hostname: "PC-A", os: "Windows 11 Pro", ramGb: 16, isolated: false, security: "compliant", lastSeen: new Date("2026-12-10T00:00:00Z"), employee: "Jane" },
  { hostname: "PC-B", os: "Windows 10 Pro", ramGb: 8, isolated: true, security: "at_risk", lastSeen: new Date("2026-10-01T00:00:00Z"), employee: null },
  { hostname: "PC-C", os: "Windows 11 Home", ramGb: 4, isolated: false, security: "at_risk", lastSeen: null, employee: "Sam" },
];

describe("report filters", () => {
  const f = (field: string, op: string, value = "") => rows.filter((r) => matches(r, [{ field, op, value }], fields, now)).map((r) => r.hostname);
  it("text", () => {
    expect(f("os", "contains", "windows 11")).toEqual(["PC-A", "PC-C"]);
    expect(f("os", "not_contains", "home")).toEqual(["PC-A", "PC-B"]);
    expect(f("employee", "empty")).toEqual(["PC-B"]);
    expect(f("employee", "not_empty")).toEqual(["PC-A", "PC-C"]);
  });
  it("numbers", () => {
    expect(f("ramGb", "gte", "8")).toEqual(["PC-A", "PC-B"]);
    expect(f("ramGb", "lte", "8")).toEqual(["PC-B", "PC-C"]);
  });
  it("dates", () => {
    expect(f("lastSeen", "last_days", "7")).toEqual(["PC-A"]);
    expect(f("lastSeen", "older_days", "30")).toEqual(["PC-B"]);
    expect(f("lastSeen", "empty")).toEqual(["PC-C"]);
  });
  it("yes/no and choices", () => {
    expect(f("isolated", "true")).toEqual(["PC-B"]);
    expect(f("security", "is", "at_risk")).toEqual(["PC-B", "PC-C"]);
    expect(f("security", "not", "at_risk")).toEqual(["PC-A"]);
  });
  it("all filters must match", () => {
    expect(rows.filter((r) => matches(r, [{ field: "security", op: "is", value: "at_risk" }, { field: "ramGb", op: "gte", value: "8" }], fields, now)).map((r) => r.hostname)).toEqual(["PC-B"]);
  });
});

describe("grouping and sorting", () => {
  it("counts per value, biggest first, with blanks as (none)", () => {
    expect(groupCounts(rows, "security")).toEqual([{ value: "at_risk", count: 2 }, { value: "compliant", count: 1 }]);
    expect(groupCounts(rows, "employee").map((g) => g.value)).toContain("(none)");
    expect(groupCounts(rows, "isolated")).toEqual([{ value: "No", count: 2 }, { value: "Yes", count: 1 }]);
  });
  it("sorts numbers, dates and text, with empty values last", () => {
    expect(sortRows(rows, { field: "ramGb", dir: "asc" }).map((r) => r.hostname)).toEqual(["PC-C", "PC-B", "PC-A"]);
    expect(sortRows(rows, { field: "lastSeen", dir: "desc" }).map((r) => r.hostname)).toEqual(["PC-A", "PC-B", "PC-C"]);
    expect(sortRows(rows, { field: "employee", dir: "asc" }).map((r) => r.hostname)).toEqual(["PC-A", "PC-C", "PC-B"]);
  });
  it("formats cells for the table and CSV", () => {
    expect(cellText(true)).toBe("Yes");
    expect(cellText(null)).toBe("");
    expect(cellText(new Date("2026-12-11T09:30:00Z"))).toBe("2026-12-11 09:30");
  });
});

describe("report validation", () => {
  it("accepts every ready-made report", () => {
    for (const s of STARTERS) expect(reportConfigSchema.safeParse(s.config).success, s.name).toBe(true);
  });
  it("refuses unknown columns, filters that don't fit the field, and bad grouping", () => {
    const base = { dataset: "devices", columns: ["hostname"], filters: [], groupBy: null, sort: null };
    expect(reportConfigSchema.safeParse({ ...base, columns: ["passwordHash"] }).success).toBe(false);
    expect(reportConfigSchema.safeParse({ ...base, filters: [{ field: "ramGb", op: "contains", value: "x" }] }).success).toBe(false);
    expect(reportConfigSchema.safeParse({ ...base, groupBy: "nope" }).success).toBe(false);
    expect(reportConfigSchema.safeParse({ ...base, dataset: "users" }).success).toBe(false);
  });
});

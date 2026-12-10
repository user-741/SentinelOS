import { describe, expect, it } from "vitest";
import { can, PERMISSIONS } from "@/lib/auth/rbac";

describe("RBAC", () => {
  it("admins hold every permission except using the staff portal", () => {
    for (const p of Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]) expect(can("ADMIN", p)).toBe(p !== "portal:use");
  });
  it("staff accounts can only use the portal", () => {
    for (const p of Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]) expect(can("STAFF", p)).toBe(p === "portal:use");
  });
  it("technicians can troubleshoot but not manage users, audit or destructive commands", () => {
    expect(can("TECHNICIAN", "devices:update")).toBe(true);
    expect(can("TECHNICIAN", "commands:execute")).toBe(true);
    expect(can("TECHNICIAN", "users:manage")).toBe(false);
    expect(can("TECHNICIAN", "audit:view")).toBe(false);
    expect(can("TECHNICIAN", "devices:delete")).toBe(false);
    expect(can("TECHNICIAN", "commands:destructive")).toBe(false);
  });
  it("viewers are read-only", () => {
    const writes = (Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]).filter((p) => !p.endsWith(":view"));
    for (const p of writes) expect(can("VIEWER", p)).toBe(false);
  });
  it("denies when there is no role", () => expect(can(null, "dashboard:view")).toBe(false));
});

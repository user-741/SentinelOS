import { describe, expect, it } from "vitest";
import { buildEnrollCmdFile, buildEnrollCommand } from "@/lib/agent-command";
import { checkinSchema, enrollSchema, mapServiceState, parseInstallDate } from "@/lib/agent-schema";

const FP = "A".repeat(64);
const TOKEN = "set_" + "x".repeat(32);
const EP = { urls: ["https://LAPTOP:47320", "https://192.168.1.10:47320"], fingerprint: FP };

describe("enrollment command", () => {
  it("pins the certificate and tries every address", () => {
    const c = buildEnrollCommand(EP, TOKEN);
    expect(c).toContain(`$fp='${FP}'`);
    expect(c).toContain("'https://LAPTOP:47320','https://192.168.1.10:47320'");
    expect(c).toContain(`-Token '${TOKEN}'`);
    expect(c).toContain("Tls12");
  });
  it("omits pinning for servers with a trusted certificate", () => {
    expect(buildEnrollCommand({ urls: ["https://sentinel.example.com"], fingerprint: null }, TOKEN)).not.toContain("ServerCertificateValidationCallback");
  });
  it("refuses values that could break out of the PowerShell string", () => {
    expect(() => buildEnrollCommand(EP, "set_abc'; Remove-Item C:\\ -Recurse #aaaaaaaaaa")).toThrow();
    expect(() => buildEnrollCommand({ urls: ["https://x';calc;'"], fingerprint: FP }, TOKEN)).toThrow();
    expect(() => buildEnrollCommand({ ...EP, fingerprint: "not-a-fingerprint" }, TOKEN)).toThrow();
    expect(() => buildEnrollCommand({ urls: [], fingerprint: FP }, TOKEN)).toThrow();
  });
  it("produces a .cmd file that requires administrator rights", () => {
    const f = buildEnrollCmdFile(EP, TOKEN);
    expect(f).toContain("net session");
    expect(f).toContain("-ExecutionPolicy Bypass");
    expect(f.split("\r\n").length).toBeGreaterThan(3);
  });
});

const facts = { hostname: "PC-01", osName: "Windows 11 Pro", osVersion: "24H2" };
const metrics = { cpuPercent: 12.5, memoryPercent: 40, diskPercent: 55 };

describe("agent payload validation", () => {
  it("accepts a minimal check-in", () => expect(checkinSchema.safeParse({ agentVersion: "0.2.0", facts, metrics }).success).toBe(true));
  it("accepts PowerShell's single-item arrays as values", () => {
    const r = checkinSchema.parse({ agentVersion: "0.2.0", facts, metrics, inventory: { services: { name: "Spooler", displayName: "Print Spooler", state: "Running", startType: "Automatic" } } });
    expect(r.inventory?.services).toHaveLength(1);
  });
  it("rejects out-of-range metrics", () => expect(checkinSchema.safeParse({ agentVersion: "0.2.0", facts, metrics: { ...metrics, cpuPercent: 250 } }).success).toBe(false));
  it("caps inventory sizes", () => {
    const apps = Array.from({ length: 3001 }, (_, i) => ({ name: `App ${i}` }));
    expect(checkinSchema.safeParse({ agentVersion: "0.2.0", facts, metrics, inventory: { applications: apps } }).success).toBe(false);
  });
  it("requires a GUID agent ID and a well-formed token to enrol", () => {
    expect(enrollSchema.safeParse({ token: TOKEN, agentId: "not-a-guid", agentVersion: "0.2.0", facts }).success).toBe(false);
    expect(enrollSchema.safeParse({ token: TOKEN, agentId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301", agentVersion: "0.2.0", facts }).success).toBe(true);
  });
  it("maps service states and registry install dates", () => {
    expect(mapServiceState("Running")).toBe("RUNNING");
    expect(mapServiceState("Stop Pending")).toBe("STOP_PENDING");
    expect(parseInstallDate("20240131")?.toISOString().slice(0, 10)).toBe("2024-01-31");
    expect(parseInstallDate("garbage")).toBeNull();
  });
});

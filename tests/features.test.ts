import { describe, expect, it } from "vitest";
import { postureChecks, postureSummary } from "@/lib/posture";
import { validateParams, type ParamSpec } from "@/lib/command-params";
import { csvCell, toCsv } from "@/lib/csv";

describe("security posture", () => {
  const good = {
    defender: { antivirusEnabled: true, realTimeProtection: true, signatureAgeDays: 0 },
    firewall: { domain: true, private: true, public: true },
    bitlocker: { protection: "On" as const },
    updates: { lastInstalledAt: new Date(Date.now() - 5 * 86_400_000).toISOString(), rebootRequired: false },
  };
  it("is compliant when every check passes", () => expect(postureSummary(good)).toBe("compliant"));
  it("is at risk when the firewall is off for a profile", () => {
    const p = { ...good, firewall: { domain: true, private: true, public: false } };
    expect(postureSummary(p)).toBe("at_risk");
    expect(postureChecks(p).find((c) => c.key === "firewall")?.detail).toContain("Public");
  });
  it("flags stale updates and pending restarts", () => {
    expect(postureSummary({ ...good, updates: { lastInstalledAt: new Date(Date.now() - 60 * 86_400_000).toISOString() } })).toBe("at_risk");
    expect(postureSummary({ ...good, updates: { ...good.updates, rebootRequired: true } })).toBe("at_risk");
  });
  it("treats unreported checks as unknown, not failed", () => {
    expect(postureSummary(null)).toBe("unknown");
    expect(postureSummary({ bitlocker: { protection: "Unknown" } })).toBe("unknown");
    expect(postureSummary({ ...good, bitlocker: { protection: "Unknown" } })).toBe("compliant");
  });
});

describe("command parameters", () => {
  const spec: ParamSpec[] = [
    { name: "Target", type: "string", pattern: "^[A-Za-z0-9.:-]{1,253}$", required: true, description: "Host" },
    { name: "Port", type: "int", min: 1, max: 65535, required: true, description: "Port" },
    { name: "Log", type: "enum", values: ["System", "Application"], required: false, description: "Log" },
  ];
  it("accepts valid values", () => expect(validateParams(spec, { Target: "intranet.local", Port: "443" })).toEqual({ ok: true, values: { Target: "intranet.local", Port: 443 } }));
  it("rejects injection attempts and bad types", () => {
    expect(validateParams(spec, { Target: "a;Remove-Item", Port: 1 }).ok).toBe(false);
    expect(validateParams(spec, { Target: "a", Port: 70000 }).ok).toBe(false);
    expect(validateParams(spec, { Target: "a", Port: 1, Log: "Security" }).ok).toBe(false);
    expect(validateParams(spec, { Target: "a", Port: 1, Extra: "x" }).ok).toBe(false);
    expect(validateParams(spec, { Port: 1 }).ok).toBe(false);
  });
});

describe("CSV export", () => {
  it("neutralises spreadsheet formulas", () => {
    expect(csvCell("=HYPERLINK(\"http://evil\")")).toBe("\"'=HYPERLINK(\"\"http://evil\"\")\"");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
  });
  it("quotes commas, quotes and newlines", () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(toCsv(["h"], [[null], [5n]])).toBe("\uFEFFh\r\n\r\n5\r\n");
  });
});

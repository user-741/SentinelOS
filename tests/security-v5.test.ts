import { describe, expect, it } from "vitest";
import { activeThreats, agentProblems, protectionsOff, securityScore, threatHandled, unapprovedRemoteTools, unusualAdmins } from "@/lib/security";
import { explainAccount, parseAdAccount, parseFixResult } from "@/lib/fix-result";
import { isNewer } from "@/lib/version-compare";
import { hostAllowed } from "@/lib/host-check";
import type { PostureReport } from "@/lib/posture";

describe("Defender threats", () => {
  it("counts only threats Defender hasn't dealt with", () => {
    expect(threatHandled(3)).toBe(true); // quarantined
    expect(threatHandled(1)).toBe(false); // detected only
    expect(threatHandled(null)).toBe(false);
    const p = { threats: [{ name: "A", status: 1 }, { name: "B", status: 3 }, { name: "C", status: null }] } as unknown as PostureReport;
    expect(activeThreats(p).map((t) => t.name)).toEqual(["A", "C"]);
    expect(activeThreats(null)).toEqual([]);
  });
});

describe("protections off", () => {
  it("lists what's off and ignores what wasn't reported", () => {
    const p = { defender: { antivirusEnabled: true, realTimeProtection: false }, firewall: { domain: true, private: false, public: null } } as unknown as PostureReport;
    expect(protectionsOff(p)).toEqual(["Real-time protection", "Firewall (Private)"]);
    expect(protectionsOff({} as PostureReport)).toEqual([]);
  });
  it("doesn't double-report real-time protection when antivirus is off", () => {
    expect(protectionsOff({ defender: { antivirusEnabled: false, realTimeProtection: false } } as unknown as PostureReport)).toEqual(["Antivirus"]);
  });
});

describe("remote access tools", () => {
  const apps = ["AnyDesk", "TeamViewer 15", "Google Chrome", "TeamViewer Meeting Add-In", "Microsoft Remote Desktop", "Chrome Remote Desktop Host"];
  it("finds each tool once, by name", () => {
    expect(unapprovedRemoteTools(apps, []).map((t) => t.id)).toEqual(["anydesk", "teamviewer", "chromeremote"]);
  });
  it("skips approved tools", () => {
    expect(unapprovedRemoteTools(apps, ["teamviewer", "chromeremote"]).map((t) => t.id)).toEqual(["anydesk"]);
  });
  it("doesn't flag Microsoft's own Remote Desktop app", () => {
    expect(unapprovedRemoteTools(["Microsoft Remote Desktop", "Remote Desktop Connection"], [])).toEqual([]);
  });
});

describe("local administrators", () => {
  it("leaves out the built-in admin, admin groups and Entra role SIDs", () => {
    const admins = [{ name: "PC1\\Administrator" }, { name: "CORP\\Domain Admins" }, { name: "PC1\\jsmith" }, { name: "AzureAD\\S-1-12-1-111-222" }, { name: "CORP\\helpdesk" }];
    expect(unusualAdmins(admins)).toEqual(["PC1\\jsmith", "CORP\\helpdesk"]);
    expect(unusualAdmins(undefined)).toEqual([]);
  });
});

describe("agent health", () => {
  it("is quiet for a healthy agent", () => {
    expect(agentProblems({ errors24h: 2, watchdogTask: true, lastRunMs: 4000, repairs: [] }, "0.5.0")).toEqual([]);
    expect(agentProblems(null)).toEqual([]);
  });
  it("reports errors, slow runs, repairs and a missing watchdog", () => {
    const p = agentProblems({ errors24h: 12, lastError: "timeout", watchdogTask: false, lastRunMs: 7 * 60_000, repairs: [{ at: "2026-12-10T00:00:00Z", what: "re-enabled the task" }] }, "0.5.0");
    expect(p).toHaveLength(4);
    expect(p[0]).toContain("12 failed runs");
  });
  it("compares versions as numbers, so 0.10 counts as newer than 0.5", () => {
    expect(agentProblems({ watchdogTask: false }, "0.10.0")).toHaveLength(1);
    expect(agentProblems({ watchdogTask: false }, "0.4.0")).toEqual([]);
  });
  it("scores only reported checks", () => {
    expect(securityScore([true, false, null, true])).toBe(67);
    expect(securityScore([null, undefined])).toBeNull();
  });
});

describe("fix results", () => {
  it("reads the before and after checks", () => {
    const r = parseFixResult('noise\n{"result":"fixed","summary":"DNS works again","checks":[{"name":"Resolves names","before":false,"after":true,"ok":true}],"adapter":"Wi-Fi"}');
    expect(r?.result).toBe("fixed");
    expect(r?.checks[0]).toEqual({ name: "Resolves names", before: false, after: true, ok: true });
    expect(r?.extra).toEqual({ adapter: "Wi-Fi" });
  });
  it("accepts a single check object (how PowerShell 5.1 writes a one-item array)", () => {
    expect(parseFixResult('{"result":"no_problem","summary":"","checks":{"name":"x","ok":true}}')?.checks).toHaveLength(1);
  });
  it("rejects unknown results and junk", () => {
    expect(parseFixResult('{"result":"maybe"}')).toBeNull();
    expect(parseFixResult("not json")).toBeNull();
    expect(parseFixResult(null)).toBeNull();
  });
});

describe("why can't they sign in", () => {
  const now = new Date("2026-12-10T00:00:00Z");
  it("says when there's no such account", () => {
    expect(explainAccount({ found: false, username: "jdoe" }, now).verdict).toContain('no account called "jdoe"');
  });
  it("puts a lockout first and offers to unlock", () => {
    const e = explainAccount({ found: true, username: "jdoe", displayName: "Jane Doe", enabled: true, lockedOut: true, lockoutSource: "JANE-PHONE", badLogonCount: 5 }, now);
    expect(e.verdict).toMatch(/^Jane Doe can't sign in: the account is locked out/);
    expect(e.reasons[0].fix).toBe("ad-unlock-account");
    expect(e.reasons[0].text).toContain("JANE-PHONE");
    expect(e.reasons.some((r) => r.text.includes("recently"))).toBe(false); // bad-password count not repeated when locked
  });
  it("counts extra problems", () => {
    const e = explainAccount({ found: true, username: "jdoe", enabled: false, passwordExpired: true }, now);
    expect(e.reasons.filter((r) => r.problem)).toHaveLength(2);
    expect(e.verdict).toContain("1 more problem");
  });
  it("warns about a password expiring soon without calling it a problem", () => {
    const e = explainAccount({ found: true, username: "jdoe", enabled: true, passwordExpires: "2026-12-13T00:00:00Z" }, now);
    expect(e.reasons[0]).toMatchObject({ problem: false, fix: "ad-require-password-change" });
    expect(e.verdict).toContain("Nothing on jdoe's account would stop them");
  });
  it("parses the agent's output and normalises a single group", () => {
    expect(parseAdAccount('{"found":true,"username":"jdoe","groups":"Staff"}')?.groups).toEqual(["Staff"]);
    expect(parseAdAccount('{"found":"yes"}')).toBeNull();
  });
});

describe("version compare", () => {
  it("compares each part as a number", () => {
    expect(isNewer("0.10.0", "0.5.0")).toBe(true);
    expect(isNewer("0.5.0", "0.5.0")).toBe(false);
    expect(isNewer("1.0", "0.9.9")).toBe(true);
    expect(isNewer("0.4.9", "0.5.0")).toBe(false);
  });
});

describe("host check (DNS rebinding)", () => {
  it("always allows this computer", () => {
    for (const h of ["127.0.0.1:47310", "localhost:47310", "[::1]:47310", "LOCALHOST"]) expect(hostAllowed(h, { SENTINEL_DESKTOP: "1" })).toBe(true);
  });
  it("refuses other names in the desktop app", () => {
    expect(hostAllowed("evil.example:47310", { SENTINEL_DESKTOP: "1" })).toBe(false);
    expect(hostAllowed(null, { SENTINEL_DESKTOP: "1" })).toBe(false);
  });
  it("uses the allow list on a server, and allows all when it's empty", () => {
    expect(hostAllowed("rmm.example.com", { SENTINEL_ALLOWED_HOSTS: "rmm.example.com, other.example" })).toBe(true);
    expect(hostAllowed("evil.example", { SENTINEL_ALLOWED_HOSTS: "rmm.example.com" })).toBe(false);
    expect(hostAllowed("anything.example", {})).toBe(true);
  });
});

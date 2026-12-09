import { describe, expect, it } from "vitest";
import { describeChange, diffApps, diffFacts, diffPosture, diffServices, rankChanges } from "@/lib/changes";

describe("diffApps", () => {
  const before = [
    { name: "Google Chrome", version: "120.0" },
    { name: "7-Zip", version: "23.01" },
    { name: "Zoom", version: "5.16" },
  ];
  it("finds installs, updates and removals", () => {
    const after = [
      { name: "Google Chrome", version: "121.0" },
      { name: "7-Zip", version: "23.01" },
      { name: "Slack", version: "4.36" },
    ];
    const c = diffApps(before, after);
    expect(c).toContainEqual({ category: "SOFTWARE", kind: "updated", subject: "Google Chrome", before: "120.0", after: "121.0" });
    expect(c).toContainEqual({ category: "SOFTWARE", kind: "installed", subject: "Slack", after: "4.36" });
    expect(c).toContainEqual({ category: "SOFTWARE", kind: "removed", subject: "Zoom", before: "5.16" });
    expect(c).toHaveLength(3);
  });
  it("calls a lower version a downgrade, comparing numbers not text", () => {
    expect(diffApps([{ name: "App", version: "10.2" }], [{ name: "App", version: "9.11" }])[0].kind).toBe("downgraded");
    expect(diffApps([{ name: "App", version: "9.11" }], [{ name: "App", version: "10.2" }])[0].kind).toBe("updated");
  });
  it("treats the first inventory as a baseline", () => expect(diffApps([], before)).toEqual([]));
  it("ignores an empty report, which means the agent could not read the list", () => expect(diffApps(before, [])).toEqual([]));
  it("reports nothing when nothing changed, whatever the order", () => expect(diffApps(before, [...before].reverse())).toEqual([]));
  it("handles two versions of one app side by side", () => {
    const c = diffApps([{ name: "Visual C++", version: "14.36" }], [{ name: "Visual C++", version: "14.36" }, { name: "Visual C++", version: "14.38" }]);
    expect(c).toEqual([{ category: "SOFTWARE", kind: "updated", subject: "Visual C++", before: "14.36", after: "14.36, 14.38" }]);
  });
});

describe("diffServices", () => {
  const before = [
    { name: "Spooler", displayName: "Print Spooler", startType: "Automatic" },
    { name: "WinDefend", displayName: "Microsoft Defender Antivirus Service", startType: "Automatic" },
  ];
  it("finds added and removed services and startup changes", () => {
    const after = [
      { name: "Spooler", displayName: "Print Spooler", startType: "Disabled" },
      { name: "TeamViewer", displayName: "TeamViewer", startType: "Automatic" },
    ];
    const c = diffServices(before, after);
    expect(c).toContainEqual({ category: "SERVICE", kind: "startup_changed", subject: "Print Spooler (Spooler)", before: "Automatic", after: "Disabled" });
    expect(c).toContainEqual({ category: "SERVICE", kind: "added", subject: "TeamViewer", after: "Automatic" });
    expect(c).toContainEqual({ category: "SERVICE", kind: "removed", subject: "Microsoft Defender Antivirus Service (WinDefend)", before: "Automatic" });
  });
  it("ignores running or stopped, which alerts already cover", () => expect(diffServices(before, before)).toEqual([]));
});

describe("diffFacts", () => {
  const base = { hostname: "PC-1", osVersion: "Windows 11 Pro 23H2", osBuild: "22631.4602", totalRamBytes: 16n * 1024n ** 3n, totalDiskBytes: 512 * 1024 ** 3, ipAddress: "10.0.0.5" };
  it("finds Windows updates, hardware and network changes", () => {
    const c = diffFacts(base, { ...base, osVersion: "Windows 11 Pro 24H2", osBuild: "26100.2605", totalRamBytes: 32n * 1024n ** 3n, ipAddress: "10.0.0.9" });
    expect(c.map((x) => x.subject)).toEqual(["Windows", "Installed memory", "IP address"]);
    expect(c[0]).toMatchObject({ before: "Windows 11 Pro 23H2 build 22631.4602", after: "Windows 11 Pro 24H2 build 26100.2605" });
    expect(c[1]).toMatchObject({ before: "16 GB", after: "32 GB" });
  });
  it("calls an older Windows build a downgrade", () => expect(diffFacts(base, { ...base, osBuild: "22631.4317" })[0].kind).toBe("downgraded"));
  it("is quiet on the first check-in and when nothing changed", () => {
    expect(diffFacts(null, base)).toEqual([]);
    expect(diffFacts(base, { ...base })).toEqual([]);
  });
  it("does not report a value going missing as a change", () => expect(diffFacts(base, { ...base, ipAddress: null })).toEqual([]));
});

describe("diffPosture", () => {
  const on = { defender: { antivirusEnabled: true, realTimeProtection: true }, firewall: { domain: true, private: true, public: true }, bitlocker: { protection: "On" as const }, updates: { lastInstalledKb: "KB5048685" } };
  it("finds security settings turned off and on", () => {
    const c = diffPosture(on, { ...on, defender: { antivirusEnabled: true, realTimeProtection: false }, firewall: { ...on.firewall, public: false } });
    expect(c).toEqual([
      { category: "SECURITY", kind: "turned_off", subject: "Real-time protection", before: "On", after: "Off" },
      { category: "SECURITY", kind: "turned_off", subject: "Firewall (Public)", before: "On", after: "Off" },
    ]);
  });
  it("records a new Windows update", () => {
    const c = diffPosture(on, { ...on, updates: { lastInstalledKb: "KB5050009" } });
    expect(c).toEqual([{ category: "SYSTEM", kind: "installed", subject: "Windows update KB5050009" }]);
    expect(describeChange(c[0])).toBe("Windows update KB5050009 installed");
  });
  it("does not treat 'not reported' as a change", () => expect(diffPosture(on, { ...on, defender: { antivirusEnabled: null, realTimeProtection: null } })).toEqual([]));
  it("needs two reports to compare", () => expect(diffPosture(null, on)).toEqual([]));
});

describe("rankChanges", () => {
  const t = (h: number) => new Date(Date.now() - h * 3_600_000);
  const changes = [
    { id: "1", category: "NETWORK" as const, subject: "IP address", detectedAt: t(1) },
    { id: "2", category: "SOFTWARE" as const, subject: "Adobe Acrobat", detectedAt: t(5) },
    { id: "3", category: "SERVICE" as const, subject: "Print Spooler (Spooler)", detectedAt: t(20) },
  ];
  it("puts a change to the alerting service first", () => {
    const r = rankChanges({ type: "SERVICE_STOPPED", title: "Print Spooler stopped" }, changes);
    expect(r.map((c) => c.id)).toEqual(["3", "2", "1"]);
    expect(r[0].likely).toBe(true);
    expect(r[1].likely).toBe(false);
    expect(r[2].likely).toBe(false);
  });
  it("puts network changes first for a PC that went offline", () => {
    const r = rankChanges({ type: "DEVICE_OFFLINE", title: "PC-1 stopped checking in" }, changes);
    expect(r[0].id).toBe("1");
    expect(r[0].likely).toBe(true);
  });
  it("puts software first for high CPU", () => expect(rankChanges({ type: "HIGH_CPU", title: "High CPU" }, changes)[0].id).toBe("2"));
  it("matches a service by its short name too", () => {
    const r = rankChanges({ type: "SERVICE_STOPPED", title: "Spooler stopped" }, changes);
    expect(r[0]).toMatchObject({ id: "3", likely: true });
  });
  it("only marks recent changes of the most relevant kind, and at most three", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, category: "SOFTWARE" as const, subject: `App ${i}`, detectedAt: t(i) }));
    const r = rankChanges({ type: "HIGH_CPU", title: "High CPU", detectedAt: new Date() }, many);
    expect(r.filter((c) => c.likely)).toHaveLength(3);
    const old = rankChanges({ type: "HIGH_CPU", title: "High CPU", detectedAt: new Date() }, [{ id: "o", category: "SOFTWARE" as const, subject: "Old app", detectedAt: t(20) }]);
    expect(old[0].likely).toBe(false);
  });
});

describe("describeChange", () => {
  it("writes plain sentences", () => {
    expect(describeChange({ kind: "updated", subject: "Google Chrome", before: "120.0", after: "121.0" })).toBe("Google Chrome updated (120.0 to 121.0)");
    expect(describeChange({ kind: "installed", subject: "Slack", after: "4.36" })).toBe("Slack installed (4.36)");
    expect(describeChange({ kind: "removed", subject: "Zoom", before: "5.16" })).toBe("Zoom removed (was 5.16)");
    expect(describeChange({ kind: "turned_off", subject: "Firewall (Public)", before: "On", after: "Off" })).toBe("Firewall (Public) turned off");
  });
});

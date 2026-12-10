import { describe, expect, it } from "vitest";
import { describeSchedule, nextRun } from "@/lib/schedule";
import { resolveParameters, SERVICE_PLACEHOLDER } from "@/lib/automation-rules";
import { alertMessage, checkWebhookUrl, maskTarget, parseEmails, summaryMessage, webhookPayload, type NoticeAlert } from "@/lib/notify-format";
import { parseInstallResult, parseUpdateScan } from "@/lib/updates";
import { commandFor, packageSchema } from "@/lib/software-packages";
import { rdpFile, rdpFileName, rdpState } from "@/lib/rdp";
import { countStatuses } from "@/lib/execution-counts";
import { diffPosture } from "@/lib/changes";

// Local dates, so these hold in any time zone.
const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi);

describe("schedules", () => {
  it("daily: later today, or tomorrow once the time has passed", () => {
    expect(nextRun({ kind: "DAILY", timeOfDay: "03:00" }, at(2026, 12, 10, 1, 0))).toEqual(at(2026, 12, 10, 3, 0));
    expect(nextRun({ kind: "DAILY", timeOfDay: "03:00" }, at(2026, 12, 10, 3, 0))).toEqual(at(2026, 12, 11, 3, 0));
    expect(nextRun({ kind: "DAILY", timeOfDay: "03:00" }, at(2026, 12, 31, 23, 0))).toEqual(at(2027, 1, 1, 3, 0));
  });
  it("weekly: the next chosen day", () => {
    // 10 Dec 2026 is a Thursday.
    expect(nextRun({ kind: "WEEKLY", timeOfDay: "03:00", weekdays: [0] }, at(2026, 12, 10, 12))).toEqual(at(2026, 12, 13, 3));
    expect(nextRun({ kind: "WEEKLY", timeOfDay: "18:30", weekdays: [4] }, at(2026, 12, 10, 12))).toEqual(at(2026, 12, 10, 18, 30));
    expect(nextRun({ kind: "WEEKLY", timeOfDay: "18:30", weekdays: [4] }, at(2026, 12, 10, 19))).toEqual(at(2026, 12, 17, 18, 30));
    expect(() => nextRun({ kind: "WEEKLY", timeOfDay: "03:00", weekdays: [] }, at(2026, 12, 10))).toThrow();
  });
  it("hourly: on the hour, at hours divisible by the interval", () => {
    expect(nextRun({ kind: "HOURLY", intervalHours: 6 }, at(2026, 12, 10, 7, 15))).toEqual(at(2026, 12, 10, 12));
    expect(nextRun({ kind: "HOURLY", intervalHours: 1 }, at(2026, 12, 10, 7, 15))).toEqual(at(2026, 12, 10, 8));
    expect(nextRun({ kind: "HOURLY", intervalHours: 24 }, at(2026, 12, 10, 7))).toEqual(at(2026, 12, 11, 0));
    expect(() => nextRun({ kind: "HOURLY", intervalHours: 5 }, at(2026, 12, 10))).toThrow();
  });
  it("reads naturally", () => {
    expect(describeSchedule({ kind: "WEEKLY", timeOfDay: "03:00", weekdays: [0] })).toBe("Every Sunday at 03:00");
    expect(describeSchedule({ kind: "WEEKLY", timeOfDay: "09:00", weekdays: [5, 1, 2, 3, 4] })).toBe("Weekdays at 09:00");
    expect(describeSchedule({ kind: "HOURLY", intervalHours: 6 })).toBe("Every 6 hours");
  });
});

describe("automation parameters", () => {
  it("fills in the service that stopped", () => {
    expect(resolveParameters({ ServiceName: SERVICE_PLACEHOLDER }, { dedupeKey: "dev1:SERVICE_STOPPED:Spooler" })).toEqual({ ServiceName: "Spooler" });
  });
  it("refuses when the alert has no service", () => {
    expect(() => resolveParameters({ ServiceName: SERVICE_PLACEHOLDER }, { dedupeKey: "dev1:LOW_DISK" })).toThrow();
  });
  it("leaves ordinary values alone", () => expect(resolveParameters({ Scope: "Security", Count: 5 })).toEqual({ Scope: "Security", Count: 5 }));
});

describe("notifications", () => {
  const a: NoticeAlert = { id: "1", title: "Low disk space on PC-1 (C:)", description: "Only 4% free.", severity: "CRITICAL", hostname: "PC-1", detectedAt: new Date(), resolved: false, recommendation: "Run Disk Cleanup.", changes: ["Steam installed (likely related)"] };
  it("includes what changed before the alert", () => {
    const m = alertMessage(a);
    expect(m.subject).toBe("[Critical] Low disk space on PC-1 (C:)");
    expect(m.text).toContain("Steam installed (likely related)");
    expect(m.html).toContain("<li>Steam installed (likely related)</li>");
  });
  it("escapes HTML in emails", () => expect(alertMessage({ ...a, title: "<script>x</script>" }).html).not.toContain("<script>"));
  it("summarises many alerts in one message", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ ...a, id: String(i), hostname: `PC-${i % 10}`, title: `Alert ${i}` }));
    const m = summaryMessage(many);
    expect(m.subject).toBe("[SentinelOS] 30 new alerts on 10 PCs");
    expect(m.text).toContain("and 15 more");
  });
  it("formats each chat service's payload", () => {
    const m = alertMessage(a);
    expect(webhookPayload("SLACK", m)).toEqual({ text: `${m.subject}\n${m.text}` });
    expect(webhookPayload("DISCORD", m)).toEqual({ content: `${m.subject}\n${m.text}` });
    const teams = webhookPayload("TEAMS", m) as { attachments: { contentType: string; content: { type: string } }[] };
    expect(teams.attachments[0].contentType).toBe("application/vnd.microsoft.card.adaptive");
    expect(teams.attachments[0].content.type).toBe("AdaptiveCard");
  });
  it("only accepts https webhooks (or this computer)", () => {
    expect(checkWebhookUrl("https://hooks.slack.com/services/x")).toBeNull();
    expect(checkWebhookUrl("http://127.0.0.1:9000/hook")).toBeNull();
    expect(checkWebhookUrl("http://hooks.example.com/x")).not.toBeNull();
    expect(checkWebhookUrl("https://user:pw@example.com/x")).not.toBeNull();
    expect(checkWebhookUrl("not a url")).not.toBeNull();
  });
  it("checks email lists", () => {
    expect(parseEmails("a@x.com, b@y.org;c@z.net")).toEqual({ ok: true, list: ["a@x.com", "b@y.org", "c@z.net"] });
    expect(parseEmails("nope").ok).toBe(false);
  });
  it("hides the secret part of webhook links", () => expect(maskTarget("SLACK", "https://hooks.slack.com/services/T0/B0/secret")).toBe("https://hooks.slack.com/..."));
});

describe("Windows update results", () => {
  it("reads a scan, including PowerShell's single-item and UTF-16 quirks", () => {
    const one = '﻿{"scannedAt":"2026-12-10T01:00:00Z","count":1,"updates":{"id":"abc-1","kb":"KB5048685","title":"2026-12 Cumulative Update for Windows 11","severity":"Critical","categories":"Security Updates","sizeBytes":812345678}}';
    const s = parseUpdateScan(one)!;
    expect(s.updates).toHaveLength(1);
    expect(s.updates[0]).toMatchObject({ updateId: "abc-1", kb: "KB5048685", severity: "Critical", category: "Security Updates", isSecurity: true });
    expect(s.updates[0].sizeBytes).toBe(812345678n);
  });
  it("reads an empty scan and rejects junk", () => {
    expect(parseUpdateScan('{"scannedAt":"2026-12-10T01:00:00Z","count":0,"updates":[]}')!.updates).toEqual([]);
    expect(parseUpdateScan("Windows Update scan failed")).toBeNull();
    expect(parseUpdateScan(null)).toBeNull();
  });
  it("marks definition updates as not security, and picks the clearest category", () => {
    const s = parseUpdateScan('{"updates":[{"id":"d1","title":"Defender update","categories":["Microsoft Defender Antivirus","Definition Updates"]},{"id":"d2","title":"Rollup","categories":["Update Rollups","Updates"]}]}')!;
    expect(s.updates.map((u) => [u.category, u.isSecurity])).toEqual([["Definition Updates", false], ["Update Rollups", false]]);
  });
  it("reads an install result", () => {
    const r = parseInstallResult('{"installed":{"kb":"KB1234567","title":"A","resultCode":2},"failed":[],"rebootRequired":true,"restartScheduled":false}')!;
    expect(r.installed).toEqual([{ kb: "KB1234567", title: "A", resultCode: 2, error: undefined }]);
    expect(r.rebootRequired).toBe(true);
  });
});

describe("software packages", () => {
  it("validates winget and MSI packages", () => {
    expect(packageSchema.safeParse({ kind: "WINGET", name: "Chrome", wingetId: "Google.Chrome" }).success).toBe(true);
    expect(packageSchema.safeParse({ kind: "WINGET", name: "Bad", wingetId: "Google Chrome; rm" }).success).toBe(false);
    expect(packageSchema.safeParse({ kind: "MSI", name: "App", msiUrl: "https://x.org/a.msi", msiSha256: "a".repeat(64) }).success).toBe(true);
    expect(packageSchema.safeParse({ kind: "MSI", name: "App", msiUrl: "http://x.org/a.msi", msiSha256: "a".repeat(64) }).success).toBe(false);
    expect(packageSchema.safeParse({ kind: "MSI", name: "App", msiUrl: "https://x.org/a.msi", msiSha256: "abc" }).success).toBe(false);
  });
  it("chooses the right approved command", () => {
    const w = { kind: "WINGET", wingetId: "Google.Chrome", msiUrl: null, msiSha256: null, msiProductCode: null };
    expect(commandFor(w, "INSTALL")).toEqual({ templateKey: "install-winget-package", parameters: { PackageId: "Google.Chrome" } });
    const m = { kind: "MSI", wingetId: null, msiUrl: "https://x.org/a.msi", msiSha256: "A".repeat(64), msiProductCode: null };
    expect(commandFor(m, "INSTALL")).toEqual({ templateKey: "install-msi", parameters: { Url: "https://x.org/a.msi", Sha256: "A".repeat(64) } });
    expect("error" in commandFor(m, "UNINSTALL")).toBe(true);
  });
});

describe("Remote Desktop", () => {
  it("is unavailable on Windows Home", () => expect(rdpState({ osName: "Windows 11 Home", ipAddress: "10.0.0.5", posture: null }).available).toBe(false));
  it("reads whether it's on and which port", () => {
    expect(rdpState({ osName: "Windows 11 Pro", ipAddress: "10.0.0.5", posture: { remoteDesktop: { enabled: true, port: 3390 } } })).toMatchObject({ available: true, enabled: true, port: 3390, address: "10.0.0.5" });
    expect(rdpState({ osName: "Windows 11 Pro", ipAddress: "10.0.0.5", posture: {} })).toMatchObject({ available: true, enabled: false, port: 3389, address: "10.0.0.5" });
  });
  it("writes a .rdp file that asks for credentials", () => {
    const f = rdpFile("10.0.0.5", 3389);
    expect(f).toContain("full address:s:10.0.0.5\r\n");
    expect(f).toContain("prompt for credentials:i:1");
    expect(rdpFile("10.0.0.5", 3390)).toContain("full address:s:10.0.0.5:3390");
    expect(rdpFileName('PC "1"/x')).toBe("PC__1__x.rdp");
  });
  it("records Remote Desktop being turned on as a change", () => {
    expect(diffPosture({ remoteDesktop: { enabled: false } }, { remoteDesktop: { enabled: true } })).toEqual([{ category: "SECURITY", kind: "turned_on", subject: "Remote Desktop", before: "Off", after: "On" }]);
  });
});

describe("status counts", () => {
  it("counts done, failed and waiting", () => expect(countStatuses(["SUCCEEDED", "FAILED", "TIMED_OUT", "QUEUED", "RUNNING", "CANCELLED"])).toEqual({ total: 6, succeeded: 1, failed: 3, pending: 2 }));
});

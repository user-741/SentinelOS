import { describe, expect, it } from "vitest";
import { addWorkingMinutes, DEFAULT_SLA, dueDates, formatMinutes, parsePolicy, resumeDueDates, slaState, workingMinutesBetween } from "@/lib/sla";
import { isAutomatedEmail, stripQuotedReply, ticketCreatedEmail, ticketNumberFromSubject, ticketReplyEmail } from "@/lib/ticket-format";

const hours = { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" };
// Local times (the SLA clock uses the console computer's time zone).
const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi);

describe("working-hours clock", () => {
  it("counts within the same day", () => {
    expect(addWorkingMinutes(at(2026, 12, 9, 10), 60, hours)).toEqual(at(2026, 12, 9, 11)); // Wednesday
  });
  it("carries over to the next working morning", () => {
    expect(addWorkingMinutes(at(2026, 12, 9, 16), 120, hours)).toEqual(at(2026, 12, 10, 10));
  });
  it("skips the weekend", () => {
    expect(addWorkingMinutes(at(2026, 12, 11, 16, 30), 60, hours)).toEqual(at(2026, 12, 14, 9, 30)); // Friday -> Monday
  });
  it("a ticket raised at night starts counting at 9", () => {
    expect(addWorkingMinutes(at(2026, 12, 9, 22), 30, hours)).toEqual(at(2026, 12, 10, 9, 30));
  });
  it("around the clock is plain time", () => {
    expect(addWorkingMinutes(at(2026, 12, 12, 23), 120, null)).toEqual(at(2026, 12, 13, 1));
  });
  it("measures working minutes between two times", () => {
    expect(workingMinutesBetween(at(2026, 12, 11, 16), at(2026, 12, 14, 10), hours)).toBe(120);
    expect(workingMinutesBetween(at(2026, 12, 14, 10), at(2026, 12, 11, 16), hours)).toBe(0);
  });
});

describe("SLA", () => {
  it("sets due times from the priority", () => {
    const d = dueDates(at(2026, 12, 9, 9), "CRITICAL", DEFAULT_SLA);
    expect(d.responseDueAt).toEqual(at(2026, 12, 9, 9, 30));
    expect(d.resolveDueAt).toEqual(at(2026, 12, 9, 13));
    expect(dueDates(at(2026, 12, 9, 9), "LOW", { ...DEFAULT_SLA, enabled: false })).toEqual({ responseDueAt: null, resolveDueAt: null });
  });
  it("moves due times by the time spent waiting on the requester", () => {
    const r = resumeDueDates({ responseDueAt: null, resolveDueAt: at(2026, 12, 9, 15), slaPausedAt: at(2026, 12, 9, 13) }, at(2026, 12, 10, 10), hours);
    expect(r.resolveDueAt).toEqual(at(2026, 12, 10, 12)); // 2 working hours were left
  });
  it("describes where a ticket stands", () => {
    const base = { status: "OPEN", createdAt: at(2026, 12, 9, 9), firstResponseAt: null, resolvedAt: null, closedAt: null, responseDueAt: at(2026, 12, 9, 10), resolveDueAt: at(2026, 12, 9, 17), slaPausedAt: null };
    expect(slaState(base, at(2026, 12, 9, 9, 10))).toEqual({ response: "on_track", resolve: "on_track" });
    expect(slaState(base, at(2026, 12, 9, 9, 50)).response).toBe("due_soon");
    expect(slaState(base, at(2026, 12, 9, 11)).response).toBe("overdue");
    expect(slaState({ ...base, firstResponseAt: at(2026, 12, 9, 9, 20) }, at(2026, 12, 9, 11)).response).toBe("met");
    expect(slaState({ ...base, status: "RESOLVED", resolvedAt: at(2026, 12, 9, 18) }).resolve).toBe("missed");
    expect(slaState({ ...base, slaPausedAt: at(2026, 12, 9, 9, 30) }, at(2026, 12, 9, 20)).resolve).toBe("paused");
    expect(slaState({ ...base, responseDueAt: null, resolveDueAt: null })).toEqual({ response: "none", resolve: "none" });
  });
  it("reads saved settings safely", () => {
    expect(parsePolicy(null)).toEqual(DEFAULT_SLA);
    expect(parsePolicy({ enabled: true, targets: DEFAULT_SLA.targets, hours: null }).hours).toBeNull();
    expect(parsePolicy({ enabled: true, targets: DEFAULT_SLA.targets, hours: { days: [], start: "09:00", end: "17:00" } }).hours).toEqual(DEFAULT_SLA.hours);
    expect(formatMinutes(90)).toBe("1 h 30 min");
    expect(formatMinutes(30)).toBe("30 min");
    expect(formatMinutes(5 * 1440)).toBe("5 days");
  });
});

describe("tickets by email", () => {
  it("finds the ticket number in a reply", () => {
    expect(ticketNumberFromSubject("RE: [#42] Printer offline")).toBe(42);
    expect(ticketNumberFromSubject("Printer #42 offline")).toBeNull();
  });
  it("keeps only the new part of a reply", () => {
    const body = "Still broken after a restart.\n\nThanks\n\nOn Tue, 9 Dec 2026 at 10:00, IT <it@example.com> wrote:\n> We restarted the spooler.";
    expect(stripQuotedReply(body)).toBe("Still broken after a restart.\n\nThanks");
    expect(stripQuotedReply("New text\n-----Original Message-----\nFrom: x")).toBe("New text");
    expect(stripQuotedReply("Text\r\n> quoted\r\nmore")).toBe("Text\nmore");
  });
  it("never turns auto-replies or bulk mail into tickets", () => {
    expect(isAutomatedEmail({ "auto-submitted": "auto-replied" }, "a@b.com")).toBe(true);
    expect(isAutomatedEmail({ "auto-submitted": "no" }, "a@b.com")).toBe(false);
    expect(isAutomatedEmail({ precedence: "bulk" }, "a@b.com")).toBe(true);
    expect(isAutomatedEmail({ "list-id": "<news.example.com>" }, "a@b.com")).toBe(true);
    expect(isAutomatedEmail({}, "MAILER-DAEMON@example.com")).toBe(true);
    expect(isAutomatedEmail({}, "no-reply@example.com")).toBe(true);
    expect(isAutomatedEmail({}, "jane@example.com")).toBe(false);
  });
  it("puts the ticket number in every subject and escapes HTML", () => {
    expect(ticketCreatedEmail({ number: 7, title: "VPN" }, "Jane", null).subject).toBe("[#7] VPN");
    const m = ticketReplyEmail({ number: 7, title: "VPN" }, "Jane", "Sam", "<script>x</script>", "https://pc:47330/portal/tickets/a");
    expect(m.subject).toBe("RE: [#7] VPN");
    expect(m.html).not.toContain("<script>");
    expect(m.text).toContain("https://pc:47330/portal/tickets/a");
  });
});

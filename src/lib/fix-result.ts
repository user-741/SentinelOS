/**
 * Reads the results of one-click fixes and account checks, and explains them in plain English.
 * Pure, so it can be unit-tested with PowerShell-shaped output.
 */

export type Check = { name: string; before: unknown; after: unknown; ok: boolean | null };
export type FixResult = { result: "fixed" | "not_fixed" | "no_problem" | "done"; summary: string; checks: Check[]; extra: Record<string, unknown> };

const asArray = <T,>(v: T | T[] | null | undefined): T[] => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);

function jsonIn(stdout: string | null | undefined): Record<string, unknown> | null {
  if (!stdout) return null;
  const text = stdout.replace(/^﻿/, "").replace(/\u0000/g, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function parseFixResult(stdout: string | null | undefined): FixResult | null {
  const j = jsonIn(stdout);
  if (!j || typeof j.result !== "string") return null;
  const result = (["fixed", "not_fixed", "no_problem", "done"] as const).find((r) => r === j.result);
  if (!result) return null;
  const checks = asArray(j.checks as Record<string, unknown> | Record<string, unknown>[])
    .filter((c) => c && typeof c === "object" && typeof c.name === "string")
    .map((c) => ({ name: String(c.name), before: c.before ?? null, after: c.after ?? null, ok: typeof c.ok === "boolean" ? c.ok : null }));
  const extra = Object.fromEntries(Object.entries(j).filter(([k]) => !["result", "summary", "checks"].includes(k)));
  return { result, summary: typeof j.summary === "string" ? j.summary : "", checks, extra };
}

export const RESULT_TEXT: Record<FixResult["result"], { label: string; tone: "ok" | "crit" | "info" | "neutral" }> = {
  fixed: { label: "Fixed and verified", tone: "ok" },
  no_problem: { label: "No problem found", tone: "ok" },
  done: { label: "Done", tone: "info" },
  not_fixed: { label: "Not fixed", tone: "crit" },
};

/** Shows a check value: true/false as Yes/No, null as "-". */
export const showValue = (v: unknown) => (v === true ? "Yes" : v === false ? "No" : v === null || v === undefined || v === "" ? "-" : String(v));

/** Which one-click fixes suit which alerts, best first. */
export const FIXES_FOR_ALERT: Record<string, string[]> = {
  LOW_DISK: ["clean-disk", "diagnose-disk-space"],
  SERVICE_STOPPED: ["summarise-event-errors"],
  HIGH_CPU: ["summarise-event-errors", "defender-quick-scan"],
  HIGH_MEMORY: ["summarise-event-errors"],
  DEFENDER_THREAT: ["defender-full-scan", "defender-update"],
  SECURITY_OFF: ["defender-update", "defender-quick-scan"],
  AGENT_PROBLEM: ["repair-agent"],
};

/** The fixes shown on a device's Troubleshoot tab, in this order. */
export const TROUBLESHOOT_KEYS = [
  "fix-network",
  "fix-dns",
  "fix-printing",
  "fix-windows-update",
  "fix-clock",
  "clean-disk",
  "diagnose-disk-space",
  "summarise-event-errors",
  "repair-system-files",
  "defender-quick-scan",
  "defender-update",
  "repair-agent",
];

/* ---------- Active Directory account checks ---------- */

export type AdAccount = {
  found: boolean;
  username: string;
  displayName?: string;
  email?: string;
  department?: string;
  title?: string;
  enabled?: boolean;
  lockedOut?: boolean;
  lockoutTime?: string | null;
  lockoutSource?: string | null;
  accountExpires?: string | null;
  passwordExpired?: boolean;
  mustChangePassword?: boolean;
  passwordNeverExpires?: boolean;
  passwordLastSet?: string | null;
  passwordExpires?: string | null;
  badLogonCount?: number;
  lastBadPassword?: string | null;
  lastLogon?: string | null;
  groups?: string[];
  ou?: string;
};

export function parseAdAccount(stdout: string | null | undefined): AdAccount | null {
  const j = jsonIn(stdout);
  if (!j || typeof j.found !== "boolean" || typeof j.username !== "string") return null;
  return { ...(j as AdAccount), groups: asArray(j.groups as string | string[]).map(String) };
}

export type AccountReason = { problem: boolean; text: string; fix?: "ad-unlock-account" | "ad-enable-account" | "ad-require-password-change" };

const day = 86_400_000;
const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" }) : "");

/**
 * Why can't this person sign in? Every reason comes from a field the domain controller
 * returned, so nothing is guessed. Problems come first.
 */
export function explainAccount(a: AdAccount, now = new Date()): { verdict: string; reasons: AccountReason[] } {
  if (!a.found) return { verdict: `There's no account called "${a.username}" in Active Directory. Check the spelling, or whether it was deleted.`, reasons: [] };
  const r: AccountReason[] = [];
  if (a.enabled === false) r.push({ problem: true, text: "The account is disabled. Nobody can sign in with it until it's enabled.", fix: "ad-enable-account" });
  if (a.lockedOut)
    r.push({
      problem: true,
      text: `The account is locked out${a.lockoutTime ? ` since ${fmt(a.lockoutTime)}` : ""} after too many wrong passwords.${a.lockoutSource ? ` The wrong passwords came from ${a.lockoutSource}: usually a phone, mapped drive or saved password there still using an old password.` : ""}`,
      fix: "ad-unlock-account",
    });
  if (a.accountExpires && new Date(a.accountExpires).getTime() < now.getTime()) r.push({ problem: true, text: `The account expired on ${fmt(a.accountExpires)}. Extend it in Active Directory Users and Computers.` });
  if (a.passwordExpired) r.push({ problem: true, text: "The password has expired. They need to choose a new one (on a domain PC, sign-in will prompt for it)." });
  else if (a.mustChangePassword) r.push({ problem: true, text: "They must change their password at next sign-in. Some apps and remote connections can't show that prompt, so sign-in there fails until it's changed on a Windows PC." });
  if (!a.passwordExpired && a.passwordExpires && !a.passwordNeverExpires) {
    const left = (new Date(a.passwordExpires).getTime() - now.getTime()) / day;
    if (left >= 0 && left < 7) r.push({ problem: false, text: `The password expires in ${Math.max(1, Math.round(left))} day${Math.round(left) === 1 ? "" : "s"} (${fmt(a.passwordExpires)}).`, fix: "ad-require-password-change" });
  }
  if (!a.lockedOut && (a.badLogonCount ?? 0) > 0)
    r.push({ problem: false, text: `${a.badLogonCount} wrong password${a.badLogonCount === 1 ? "" : "s"} recently${a.lastBadPassword ? `, the last at ${fmt(a.lastBadPassword)}` : ""}. The account isn't locked.` });
  if (a.lastLogon) r.push({ problem: false, text: `Last successful sign-in: ${fmt(a.lastLogon)} (can be up to 14 days behind; it's how Active Directory reports it).` });
  const problems = r.filter((x) => x.problem).length;
  const verdict = problems
    ? `${a.displayName || a.username} can't sign in: ${r.find((x) => x.problem)!.text.split(". ")[0].replace(/^The /, "the ").replace(/\.$/, "")}.${problems > 1 ? ` There ${problems - 1 === 1 ? "is" : "are"} ${problems - 1} more problem${problems - 1 === 1 ? "" : "s"} below.` : ""}`
    : `Nothing on ${a.displayName || a.username}'s account would stop them signing in: it's enabled, not locked, and the password is valid. Check the PC they're using (network, clock, cached credentials) or the app itself.`;
  return { verdict, reasons: r };
}

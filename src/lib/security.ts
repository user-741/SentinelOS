import { isNewer } from "@/lib/version-compare";
/**
 * Security Centre rules: Defender detections, protection turned off, unapproved remote-access
 * tools, local administrators and agent health. Pure, so they can be unit-tested.
 */
import type { PostureReport } from "@/lib/posture";

/* ---------- Microsoft Defender detections ---------- */

/** ThreatStatusID values from Get-MpThreatDetection. */
export const THREAT_STATUS: Record<number, string> = {
  0: "Unknown",
  1: "Detected",
  2: "Cleaned",
  3: "Quarantined",
  4: "Removed",
  5: "Allowed by a user",
  6: "Blocked",
  102: "Quarantine failed",
  103: "Removal failed",
  104: "Allow failed",
  105: "Abandoned",
  107: "Block failed",
};
/** Detections Defender dealt with. Anything else still needs a person to look at it. */
const HANDLED = new Set([2, 3, 4, 6]);
export const threatHandled = (status: number | null | undefined) => status !== null && status !== undefined && HANDLED.has(status);

export type Threat = { id?: string; name?: string; detectedAt?: string | Date | null; status?: number | null; resources?: string[] };
export const activeThreats = (p: PostureReport | null | undefined): Threat[] => (p?.threats ?? []).filter((t) => !threatHandled(t.status));

/* ---------- protection turned off ---------- */

/** Security protections that are off. Unknown (not reported) is not counted as off. */
export function protectionsOff(p: PostureReport | null | undefined): string[] {
  if (!p) return [];
  const off: string[] = [];
  if (p.defender?.antivirusEnabled === false) off.push("Antivirus");
  if (p.defender?.antivirusEnabled !== false && p.defender?.realTimeProtection === false) off.push("Real-time protection");
  for (const [k, label] of [["domain", "Domain"], ["private", "Private"], ["public", "Public"]] as const) if (p.firewall?.[k] === false) off.push(`Firewall (${label})`);
  return off;
}

/* ---------- remote-access tools ---------- */

/** Common remote-access tools. Attackers and scammers use them too, so unapproved ones are flagged. */
export const REMOTE_TOOLS: { id: string; name: string; match: RegExp }[] = [
  { id: "anydesk", name: "AnyDesk", match: /^anydesk/i },
  { id: "teamviewer", name: "TeamViewer", match: /^teamviewer/i },
  { id: "rustdesk", name: "RustDesk", match: /^rustdesk/i },
  { id: "screenconnect", name: "ScreenConnect (ConnectWise Control)", match: /screenconnect|connectwise control/i },
  { id: "splashtop", name: "Splashtop", match: /^splashtop/i },
  { id: "logmein", name: "LogMeIn / GoTo", match: /^logmein|^goto (resolve|assist)/i },
  { id: "ultraviewer", name: "UltraViewer", match: /^ultraviewer/i },
  { id: "supremo", name: "Supremo", match: /^supremo/i },
  { id: "chromeremote", name: "Chrome Remote Desktop", match: /^chrome remote desktop/i },
  { id: "vnc", name: "VNC (RealVNC, TightVNC, UltraVNC)", match: /^(realvnc|vnc (server|viewer|connect)|tightvnc|ultravnc)/i },
  { id: "ammyy", name: "Ammyy Admin", match: /^ammyy/i },
  { id: "zoho", name: "Zoho Assist", match: /^zoho assist/i },
  { id: "parsec", name: "Parsec", match: /^parsec/i },
  { id: "meshagent", name: "MeshCentral agent", match: /^mesh ?agent/i },
];

/** Remote-access tools found in an app list, minus the approved ones. */
export function unapprovedRemoteTools(appNames: string[], approved: string[]): { id: string; name: string; app: string }[] {
  const found = new Map<string, { id: string; name: string; app: string }>();
  for (const app of appNames)
    for (const t of REMOTE_TOOLS) if (!approved.includes(t.id) && t.match.test(app.trim()) && !found.has(t.id)) found.set(t.id, { id: t.id, name: t.name, app });
  return [...found.values()];
}

/* ---------- local administrators ---------- */

/**
 * Admin accounts worth a look: everything except the built-in Administrator account and
 * domain groups whose job is administration. A person's own account being an admin is the
 * usual finding (it lets malware install itself).
 */
export function unusualAdmins(admins: { name?: string; kind?: string }[] | undefined): string[] {
  const expected = /\\(Administrator|Domain Admins|Enterprise Admins|Administrateur|Administrador)$/i;
  return (admins ?? [])
    .map((a) => a.name ?? "")
    .filter((n) => n && !expected.test(n) && !/^S-1-12-1-/.test(n.split("\\").pop() ?? "")); // Entra ID role SIDs
}

/* ---------- agent health ---------- */

export type AgentHealth = {
  lastRunMs?: number | null;
  errors24h?: number | null;
  lastError?: string | null;
  lastErrorAt?: string | Date | null;
  watchdogTask?: boolean | null;
  repairs?: { at: string | Date; what: string }[];
  psVersion?: string | null;
  backgroundJobs?: number | null;
  isolatedSince?: string | null;
  protection?: { on?: boolean | null; error?: string | null };
  signatureError?: string | null;
  tamper?: { at: Date; what: string }[];
  /** Set by the console when the agent was removed on the PC with its removal code. */
  removedAt?: string;
  removedBy?: string;
};

/** Plain-English problems with an agent, or [] if it's healthy. */
export function agentProblems(h: AgentHealth | null | undefined, agentVersion?: string | null): string[] {
  if (!h) return [];
  const out: string[] = [];
  if ((h.errors24h ?? 0) >= 10) out.push(`${h.errors24h} failed runs in the last 24 hours${h.lastError ? ` (last: ${h.lastError})` : ""}`);
  if (h.watchdogTask === false && agentVersion && !isNewer("0.5.0", agentVersion)) out.push("The watchdog task is missing, so the agent can't repair itself");
  if ((h.lastRunMs ?? 0) > 5 * 60_000) out.push(`Each run takes ${Math.round((h.lastRunMs ?? 0) / 60_000)} minutes (it should take seconds)`);
  if (h.signatureError) out.push(`It refused code that isn't signed with the SentinelOS release key: ${h.signatureError}`);
  if ((h.repairs ?? []).length > 0) out.push(`The watchdog had to repair the agent: ${h.repairs![0].what}`);
  return out;
}

/** A 0-100 security score: the share of checks passing, ignoring ones that weren't reported. */
export function securityScore(checks: (boolean | null | undefined)[]): number | null {
  const known = checks.filter((c): c is boolean => typeof c === "boolean");
  return known.length ? Math.round((known.filter(Boolean).length / known.length) * 100) : null;
}

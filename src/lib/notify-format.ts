/** Builds alert notification messages for email and chat webhooks. Pure, so it can be unit-tested. */

export type Kind = "EMAIL" | "TEAMS" | "SLACK" | "DISCORD" | "WEBHOOK";
export type Severity = "INFO" | "WARNING" | "CRITICAL";
export const SEVERITY_RANK: Record<Severity, number> = { INFO: 0, WARNING: 1, CRITICAL: 2 };

export type NoticeAlert = {
  id: string;
  title: string;
  description: string;
  severity: Severity;
  hostname: string;
  detectedAt: Date;
  resolved: boolean;
  recommendation?: string | null;
  /** Changes on the PC before the alert ("Likely related" ones first). */
  changes?: string[];
};

export type Message = { subject: string; text: string; html: string };

/** Messages more than this many at once are sent as one summary, so an outage doesn't flood people. */
export const SUMMARY_OVER = 5;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const sev = (a: NoticeAlert) => (a.resolved ? "Resolved" : a.severity === "CRITICAL" ? "Critical" : a.severity === "WARNING" ? "Warning" : "Info");
const when = (d: Date) => d.toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" });

export function alertMessage(a: NoticeAlert, consoleUrl?: string): Message {
  const subject = `[${sev(a)}] ${a.title}`;
  const lines = [
    a.resolved ? `This alert has cleared on ${a.hostname}.` : a.description,
    `PC: ${a.hostname}`,
    `${a.resolved ? "First seen" : "Detected"}: ${when(a.detectedAt)}`,
    ...(a.recommendation && !a.resolved ? [`Suggested fix: ${a.recommendation}`] : []),
    ...(a.changes?.length && !a.resolved ? ["", "What changed on this PC in the 24 hours before:", ...a.changes.map((c) => `- ${c}`)] : []),
    ...(consoleUrl ? ["", `Open SentinelOS: ${consoleUrl}/alerts`] : []),
  ];
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1b1f24">
<p style="margin:0 0 8px"><strong>${esc(subject)}</strong></p>
<p style="margin:0 0 8px">${esc(a.resolved ? `This alert has cleared on ${a.hostname}.` : a.description)}</p>
<table style="border-collapse:collapse;margin:0 0 8px"><tr><td style="padding:2px 12px 2px 0;color:#5c6670">PC</td><td>${esc(a.hostname)}</td></tr><tr><td style="padding:2px 12px 2px 0;color:#5c6670">${a.resolved ? "First seen" : "Detected"}</td><td>${esc(when(a.detectedAt))}</td></tr>${a.recommendation && !a.resolved ? `<tr><td style="padding:2px 12px 2px 0;color:#5c6670;vertical-align:top">Suggested fix</td><td>${esc(a.recommendation)}</td></tr>` : ""}</table>
${a.changes?.length && !a.resolved ? `<p style="margin:8px 0 4px">What changed on this PC in the 24 hours before:</p><ul style="margin:0 0 8px;padding-left:18px">${a.changes.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}
${consoleUrl ? `<p style="margin:8px 0 0;color:#5c6670">Open SentinelOS on the console computer to act on it.</p>` : ""}
</div>`;
  return { subject, text: lines.join("\n"), html };
}

export function summaryMessage(alerts: NoticeAlert[], consoleUrl?: string): Message {
  const open = alerts.filter((a) => !a.resolved);
  const cleared = alerts.length - open.length;
  const pcs = new Set(alerts.map((a) => a.hostname)).size;
  const subject = `[SentinelOS] ${open.length} new alert${open.length === 1 ? "" : "s"}${cleared ? `, ${cleared} cleared` : ""} on ${pcs} PC${pcs === 1 ? "" : "s"}`;
  const list = alerts.slice(0, 15).map((a) => `- [${sev(a)}] ${a.title}`);
  const more = alerts.length > 15 ? [`- and ${alerts.length - 15} more`] : [];
  const text = [subject, "", ...list, ...more, ...(consoleUrl ? ["", `Open SentinelOS: ${consoleUrl}/alerts`] : [])].join("\n");
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1b1f24"><p><strong>${esc(subject)}</strong></p><ul style="padding-left:18px">${alerts
    .slice(0, 15)
    .map((a) => `<li>[${sev(a)}] ${esc(a.title)}</li>`)
    .join("")}${alerts.length > 15 ? `<li>and ${alerts.length - 15} more</li>` : ""}</ul></div>`;
  return { subject, text, html };
}

/** The JSON body each chat service expects. */
export function webhookPayload(kind: Exclude<Kind, "EMAIL">, m: Message): unknown {
  // Chat messages lead with the subject (the alert's title); emails show it as the subject line.
  const full = m.text.startsWith(m.subject) ? m.text : `${m.subject}\n${m.text}`;
  if (kind === "SLACK") return { text: full.length > 3900 ? full.slice(0, 3900) + "..." : full };
  if (kind === "DISCORD") return { content: full.length > 1900 ? full.slice(0, 1900) + "..." : full };
  if (kind === "TEAMS")
    // Microsoft Teams "Workflows" (Power Automate) webhooks take an Adaptive Card.
    return {
      type: "message",
      attachments: [
        {
          contentType: "application/vnd.microsoft.card.adaptive",
          content: {
            $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
            type: "AdaptiveCard",
            version: "1.4",
            body: [
              { type: "TextBlock", text: m.subject, weight: "Bolder", size: "Medium", wrap: true },
              { type: "TextBlock", text: m.text.split("\n").slice(m.text.startsWith(m.subject) ? 2 : 0).join("\n\n"), wrap: true },
            ],
          },
        },
      ],
    };
  return { subject: m.subject, text: full };
}

/** Webhook links must be HTTPS, except on this computer (for local relays and testing). */
export function checkWebhookUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "That isn't a valid link";
  }
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return "Use an https:// link";
  if (u.username || u.password) return "Don't put a user name or password in the link";
  return null;
}

export function parseEmails(raw: string): { ok: true; list: string[] } | { ok: false; error: string } {
  const list = raw
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.length === 0) return { ok: false, error: "Enter at least one email address" };
  if (list.length > 20) return { ok: false, error: "Up to 20 addresses" };
  const bad = list.find((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  if (bad) return { ok: false, error: `"${bad}" isn't an email address` };
  return { ok: true, list };
}

/** Shows enough of a secret link to recognise it. */
export const maskTarget = (kind: string, target: string) => {
  if (kind === "EMAIL") return target;
  try {
    const u = new URL(target);
    return `${u.protocol}//${u.host}/...`;
  } catch {
    return "(hidden)";
  }
};

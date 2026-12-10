/** Emails sent to the person a ticket is for. Pure, so they can be tested. */
import type { Message } from "@/lib/notify-format";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Every subject carries [#number] so replies by email land on the same ticket. */
export const ticketSubject = (number: number, title: string, prefix = "") => `${prefix}[#${number}] ${title}`.slice(0, 200);

/** Finds the ticket number in a reply's subject, e.g. "RE: [#42] Printer offline". */
export function ticketNumberFromSubject(subject: string): number | null {
  const m = /\[#(\d{1,9})\]/.exec(subject);
  return m ? Number(m[1]) : null;
}

type T = { number: number; title: string };

function wrap(lines: string[], portalUrl: string | null, footer: string) {
  const text = [...lines, "", ...(portalUrl ? [`See your ticket: ${portalUrl}`, ""] : []), footer].join("\n");
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1f2328;line-height:1.5">${lines
    .map((l) => (l ? `<p style="margin:0 0 8px">${esc(l).replace(/\n/g, "<br>")}</p>` : ""))
    .join("")}${portalUrl ? `<p style="margin:12px 0"><a href="${esc(portalUrl)}">See your ticket</a></p>` : ""}<p style="margin:16px 0 0;color:#5c6670;font-size:12px">${esc(footer)}</p></div>`;
  return { text, html };
}

const REPLY_FOOTER = "Reply to this email to add to your ticket. Keep [#number] in the subject.";

export function ticketCreatedEmail(t: T, name: string, portalUrl: string | null): Message {
  return { subject: ticketSubject(t.number, t.title), ...wrap([`Hi ${name},`, `We've got your request and it's ticket #${t.number}: ${t.title}.`, "We'll let you know when someone replies."], portalUrl, REPLY_FOOTER) };
}

export function ticketReplyEmail(t: T, name: string, from: string, body: string, portalUrl: string | null): Message {
  return { subject: ticketSubject(t.number, t.title, "RE: "), ...wrap([`Hi ${name},`, `${from} replied to ticket #${t.number}:`, body], portalUrl, REPLY_FOOTER) };
}

export function ticketResolvedEmail(t: T, name: string, resolution: string | null, portalUrl: string | null): Message {
  return {
    subject: ticketSubject(t.number, t.title, "Resolved: "),
    ...wrap([`Hi ${name},`, `Ticket #${t.number} has been resolved.`, ...(resolution ? [`What we did: ${resolution}`] : []), "If it's still a problem, reply to this email and the ticket opens again."], portalUrl, REPLY_FOOTER),
  };
}

export function portalInviteEmail(name: string, link: string, days: number): Message {
  return {
    subject: "Your IT help portal",
    ...wrap([`Hi ${name},`, "You can now raise IT requests and follow them in the IT help portal.", `Choose your password here. The link works once and expires in ${days} days:`, link], null, "If you weren't expecting this, you can ignore it."),
  };
}

/** Removes the quoted earlier message and signatures from an email reply, so only the new text is kept. */
export function stripQuotedReply(body: string): string {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    const l = line.trim();
    if (/^On .{4,200} wrote:$/i.test(l) || /^-{2,}\s*Original Message\s*-{2,}$/i.test(l) || /^_{5,}$/.test(l) || /^From:\s.+/i.test(l) || l === "--" || l === "-- ") break;
    if (l.startsWith(">")) continue;
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Auto-replies and bulk mail must never open tickets, or two mail systems can loop forever. */
export function isAutomatedEmail(headers: Record<string, string | undefined>, from: string): boolean {
  const h = (k: string) => (headers[k.toLowerCase()] ?? "").toLowerCase();
  if (h("auto-submitted") && h("auto-submitted") !== "no") return true;
  if (h("x-autoreply") || h("x-autorespond") || h("x-auto-response-suppress").includes("all")) return true;
  if (["bulk", "junk", "list", "auto_reply"].includes(h("precedence"))) return true;
  if (h("list-id") || h("list-unsubscribe")) return true;
  return /^(mailer-daemon|postmaster|no-?reply|do-?not-?reply)@/i.test(from);
}

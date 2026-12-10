import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/auth/totp";
import { addComment, createTicket } from "@/lib/tickets";
import { isAutomatedEmail, stripQuotedReply, ticketNumberFromSubject } from "@/lib/ticket-format";

/**
 * Email-to-ticket: reads a helpdesk mailbox over IMAP every minute.
 * - A new email from an employee opens a ticket for them.
 * - A reply with [#number] in the subject is added to that ticket (and reopens it if it was resolved).
 * - Emails from unknown senders are ignored unless "accept from anyone" is on.
 * - Auto-replies, bulk mail and our own notifications are never turned into tickets (no mail loops).
 * Each email is handled once (by Message-ID) and marked as read.
 */
export const mailInSchema = z
  .object({
    enabled: z.boolean(),
    host: z.string().trim().min(1).max(253).regex(/^[A-Za-z0-9.-]+$/, "Enter a server name like imap.example.com"),
    port: z.number().int().min(1).max(65535),
    secure: z.boolean(),
    user: z.string().trim().min(1).max(254),
    password: z.string().max(500).optional(),
    folder: z.string().trim().max(100).default("INBOX"),
    acceptUnknown: z.boolean(),
  })
  .strict();

export type MailInSettings = { enabled: boolean; host: string; port: number; secure: boolean; user: string; password?: string; folder: string; acceptUnknown: boolean };
type Stored = Omit<MailInSettings, "password"> & { passwordEnc?: string; lastCheckedAt?: string; lastError?: string | null; lastCount?: number };

export async function getMailIn(): Promise<(MailInSettings & { lastCheckedAt?: string; lastError?: string | null; lastCount?: number }) | null> {
  const v = (await prisma.appSetting.findUnique({ where: { key: "mailIn" } }))?.value as Stored | undefined;
  if (!v) return null;
  return { ...v, password: v.passwordEnc ? (decryptSecret(v.passwordEnc) ?? undefined) : undefined };
}

/** Saves the mailbox settings. An empty password keeps the saved one. */
export async function saveMailIn(s: MailInSettings) {
  const prev = (await prisma.appSetting.findUnique({ where: { key: "mailIn" } }))?.value as Stored | undefined;
  const value: Stored = { enabled: s.enabled, host: s.host, port: s.port, secure: s.secure, user: s.user, folder: s.folder || "INBOX", acceptUnknown: s.acceptUnknown, passwordEnc: s.password ? encryptSecret(s.password) : prev?.passwordEnc, lastCheckedAt: prev?.lastCheckedAt, lastError: null };
  await prisma.appSetting.upsert({ where: { key: "mailIn" }, update: { value }, create: { key: "mailIn", value } });
}

async function setStatus(patch: Partial<Stored>) {
  const row = await prisma.appSetting.findUnique({ where: { key: "mailIn" } });
  if (!row) return;
  await prisma.appSetting.update({ where: { key: "mailIn" }, data: { value: { ...(row.value as Stored), ...patch } } });
}

export type Inbound = { messageId: string; from: string; fromName: string; subject: string; text: string; headers: Record<string, string | undefined> };

/** Decides what an email becomes. Exported so it can be tested without a mailbox. */
export async function handleInbound(m: Inbound, opts: { acceptUnknown: boolean; ownAddresses: string[] }) {
  const from = m.from.trim().toLowerCase();
  const messageId = m.messageId || createHash("sha256").update(`${from}|${m.subject}|${m.text.slice(0, 500)}`).digest("hex");
  if (await prisma.inboundEmail.findUnique({ where: { messageId } })) return "duplicate" as const;
  const record = (result: string, ticketId?: string) => prisma.inboundEmail.create({ data: { messageId, fromEmail: from.slice(0, 254), subject: m.subject.slice(0, 300), result, ticketId: ticketId ?? null } });

  if (opts.ownAddresses.includes(from)) return (await record("ignored_loop")).result;
  if (isAutomatedEmail(m.headers, from)) return (await record("ignored_auto_reply")).result;

  const employee = await prisma.employee.findFirst({ where: { email: { equals: from, mode: "insensitive" }, isActive: true } });
  const body = stripQuotedReply(m.text).slice(0, 10_000) || "(no text)";
  const number = ticketNumberFromSubject(m.subject);
  if (number) {
    const t = await prisma.ticket.findUnique({ where: { number } });
    // Only the person the ticket is for can add to it by email.
    if (t && employee && t.requesterId === employee.id) {
      await addComment({ ticketId: t.id, body, isInternal: false, requesterId: employee.id, viaEmail: true, fromRequester: true });
      return (await record("comment_added", t.id)).result;
    }
  }
  if (!employee && !opts.acceptUnknown) return (await record("ignored_unknown_sender")).result;
  const title = m.subject.replace(/^((re|fw|fwd|aw)\s*:\s*)+/i, "").trim().slice(0, 160) || "Email to IT";
  const description = employee ? body : `From: ${m.fromName ? `${m.fromName} <${from}>` : from}\n\n${body}`;
  const t = await createTicket({ title: title.length >= 3 ? title : `Email: ${title}`, description, requesterId: employee?.id ?? null, source: "EMAIL" });
  return (await record("ticket_created", t.id)).result;
}

let running = false;

/** Reads new mail. Called every minute; does nothing unless email-to-ticket is on. */
export async function pollMailbox(): Promise<{ handled: number } | null> {
  const s = await getMailIn();
  if (!s?.enabled || running) return null;
  running = true;
  const { ImapFlow } = await import("imapflow");
  const { simpleParser } = await import("mailparser");
  const client = new ImapFlow({ host: s.host, port: s.port, secure: s.secure, auth: { user: s.user, pass: s.password ?? "" }, logger: false, socketTimeout: 60_000, greetingTimeout: 15_000 });
  let handled = 0;
  try {
    await client.connect();
    const lock = await client.getMailboxLock(s.folder || "INBOX");
    try {
      const smtp = (await prisma.appSetting.findUnique({ where: { key: "smtp" } }))?.value as { from?: string } | undefined;
      const own = [s.user, smtp?.from ?? ""].map((a) => (/<([^>]+)>/.exec(a)?.[1] ?? a).trim().toLowerCase()).filter((a) => a.includes("@"));
      const uids = ((await client.search({ seen: false }, { uid: true })) || []).slice(0, 25);
      for (const uid of uids) {
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (!msg || !msg.source) continue;
        const p = await simpleParser(msg.source);
        const fromAddr = p.from?.value?.[0];
        const headers: Record<string, string | undefined> = {};
        for (const [k, v] of p.headers) headers[k.toLowerCase()] = typeof v === "string" ? v : Array.isArray(v) ? v.join(", ") : v && typeof v === "object" && "value" in v ? String((v as { value: unknown }).value) : String(v ?? "");
        if (fromAddr?.address) {
          await handleInbound({ messageId: p.messageId ?? "", from: fromAddr.address, fromName: fromAddr.name ?? "", subject: p.subject ?? "", text: p.text ?? (typeof p.html === "string" ? p.html.replace(/<[^>]+>/g, " ") : ""), headers }, { acceptUnknown: s.acceptUnknown, ownAddresses: own });
          handled++;
        }
        await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
      }
    } finally {
      lock.release();
    }
    await client.logout();
    await setStatus({ lastCheckedAt: new Date().toISOString(), lastError: null, lastCount: handled });
    return { handled };
  } catch (e) {
    await setStatus({ lastCheckedAt: new Date().toISOString(), lastError: (e instanceof Error ? e.message : String(e)).slice(0, 300) });
    client.close();
    return null;
  } finally {
    running = false;
  }
}

/** Tries the mailbox settings without reading any mail. */
export async function testMailbox(s: MailInSettings): Promise<string | null> {
  const { ImapFlow } = await import("imapflow");
  const client = new ImapFlow({ host: s.host, port: s.port, secure: s.secure, auth: { user: s.user, pass: s.password ?? "" }, logger: false, socketTimeout: 20_000, greetingTimeout: 10_000 });
  try {
    await client.connect();
    const status = await client.status(s.folder || "INBOX", { messages: true, unseen: true });
    await client.logout();
    if (!status) return `Connected, but couldn't open ${s.folder || "INBOX"}.`;
    return `Connected. ${status.unseen ?? 0} unread of ${status.messages ?? 0} emails in ${s.folder || "INBOX"}.`;
  } catch (e) {
    client.close();
    throw new Error((e as { responseText?: string }).responseText || (e instanceof Error ? e.message : String(e)));
  }
}

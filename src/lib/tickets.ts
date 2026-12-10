import "server-only";
import { prisma } from "@/lib/db";
import { dueDates, parsePolicy, resumeDueDates, type Priority, type SlaPolicy } from "@/lib/sla";
import { ticketCreatedEmail, ticketReplyEmail, ticketResolvedEmail } from "@/lib/ticket-format";

export type TicketStatus = "OPEN" | "IN_PROGRESS" | "WAITING" | "ESCALATED" | "RESOLVED" | "CLOSED";
export type TicketSource = "CONSOLE" | "PORTAL" | "EMAIL" | "ALERT" | "AUTOMATION";

export async function getSlaPolicy(): Promise<SlaPolicy> {
  return parsePolicy((await prisma.appSetting.findUnique({ where: { key: "sla" } }))?.value ?? null);
}

/** Where staff open the portal: set by the desktop app, or SENTINEL_PUBLIC_URL on a server. */
export function portalUrl(ticketId?: string): string | null {
  const base = process.env.SENTINEL_PORTAL_URL || (process.env.SENTINEL_PUBLIC_URL ? `${process.env.SENTINEL_PUBLIC_URL.replace(/\/$/, "")}/portal` : "");
  if (!base) return null;
  return ticketId ? `${base}/tickets/${ticketId}` : base;
}

/** Emails the requester, if they have an email address and email is set up. Never throws. */
async function emailRequester(requesterId: string | null, build: (name: string) => Parameters<typeof import("@/lib/notify").sendEmail>[1]) {
  if (!requesterId) return;
  try {
    const { getSmtp, sendEmail } = await import("@/lib/notify");
    if (!(await getSmtp())) return;
    const e = await prisma.employee.findUnique({ where: { id: requesterId }, select: { email: true, name: true, isActive: true } });
    if (!e?.email || !e.isActive) return;
    const settings = (await prisma.appSetting.findUnique({ where: { key: "helpdesk" } }))?.value as { emailRequesters?: boolean } | undefined;
    if (settings?.emailRequesters === false) return;
    await sendEmail([e.email], build(e.name.split(" ")[0] || e.name));
  } catch (err) {
    console.error(JSON.stringify({ level: "error", msg: "requester email failed", err: String(err) }));
  }
}

export async function createTicket(input: {
  title: string;
  description: string;
  priority?: Priority;
  deviceId?: string | null;
  requesterId?: string | null;
  assigneeId?: string | null;
  createdById?: string | null;
  source: TicketSource;
  /** Don't send the "we've got your request" email (for example when an alert opens it). */
  quiet?: boolean;
}) {
  const priority = input.priority ?? "MEDIUM";
  const now = new Date();
  const due = dueDates(now, priority, await getSlaPolicy());
  const ticket = await prisma.ticket.create({
    data: {
      title: input.title,
      description: input.description,
      priority,
      deviceId: input.deviceId ?? null,
      requesterId: input.requesterId ?? null,
      assigneeId: input.assigneeId ?? null,
      createdById: input.createdById ?? null,
      source: input.source,
      createdAt: now,
      ...due,
    },
  });
  if (!input.quiet) await emailRequester(ticket.requesterId, (name) => ticketCreatedEmail(ticket, name, portalUrl(ticket.id)));
  return ticket;
}

/**
 * Applies a status, priority or assignment change by a technician, keeping the SLA clock right:
 * waiting on the requester pauses it, a technician's change counts as the first response, and a
 * priority change moves the due times.
 */
export async function updateTicket(
  id: string,
  input: { status?: TicketStatus; priority?: Priority; assigneeId?: string | null; deviceId?: string | null; resolution?: string; title?: string; requesterId?: string | null },
  by: { kind: "technician" | "requester" | "system" },
) {
  const before = await prisma.ticket.findUnique({ where: { id } });
  if (!before) return null;
  const now = new Date();
  const policy = await getSlaPolicy();
  const data: Record<string, unknown> = { ...input };
  if (input.status && input.status !== before.status) {
    data.resolvedAt = input.status === "RESOLVED" ? now : input.status === "CLOSED" ? (before.resolvedAt ?? now) : null;
    data.closedAt = input.status === "CLOSED" ? now : null;
    if (by.kind === "technician" && !before.firstResponseAt) data.firstResponseAt = now;
    if (input.status === "WAITING" && !before.slaPausedAt) data.slaPausedAt = now;
    if (input.status !== "WAITING" && before.slaPausedAt) {
      Object.assign(data, resumeDueDates(before, now, policy.hours));
      data.slaPausedAt = null;
    }
    // Opened again: the resolve clock carries on from where it was.
    if ((before.status === "RESOLVED" || before.status === "CLOSED") && input.status !== "RESOLVED" && input.status !== "CLOSED") data.resolveBreachedAt = before.resolveBreachedAt;
  }
  if (input.priority && input.priority !== before.priority && policy.enabled && !before.resolvedAt) {
    const fresh = dueDates(before.createdAt, input.priority, policy);
    if (!before.firstResponseAt) data.responseDueAt = fresh.responseDueAt;
    data.resolveDueAt = fresh.resolveDueAt;
    data.responseBreachedAt = null;
    data.resolveBreachedAt = null;
  }
  const ticket = await prisma.ticket.update({ where: { id }, data });
  if (input.status === "RESOLVED" && before.status !== "RESOLVED") await emailRequester(ticket.requesterId, (name) => ticketResolvedEmail(ticket, name, ticket.resolution, portalUrl(ticket.id)));
  return { before, ticket };
}

/**
 * Adds a note or reply. A technician's reply (not internal) is emailed to the requester and counts as
 * the first response. The requester writing back reopens a resolved ticket and restarts a paused clock.
 */
export async function addComment(input: { ticketId: string; body: string; isInternal: boolean; authorId?: string | null; requesterId?: string | null; viaEmail?: boolean; fromRequester?: boolean }) {
  const t = await prisma.ticket.findUnique({ where: { id: input.ticketId } });
  if (!t) return null;
  const comment = await prisma.ticketComment.create({
    data: { ticketId: t.id, body: input.body, isInternal: input.isInternal, authorId: input.authorId ?? null, requesterId: input.requesterId ?? null, viaEmail: input.viaEmail ?? false },
  });
  const now = new Date();
  if (input.fromRequester) {
    if (t.status === "RESOLVED" || t.status === "CLOSED" || t.status === "WAITING") await updateTicket(t.id, { status: "OPEN" }, { kind: "requester" });
    else await prisma.ticket.update({ where: { id: t.id }, data: { updatedAt: now } });
  } else {
    await prisma.ticket.update({ where: { id: t.id }, data: { updatedAt: now, ...(!input.isInternal && !t.firstResponseAt ? { firstResponseAt: now } : {}) } });
    if (!input.isInternal) {
      const author = input.authorId ? await prisma.user.findUnique({ where: { id: input.authorId }, select: { name: true } }) : null;
      await emailRequester(t.requesterId, (name) => ticketReplyEmail(t, name, author?.name ?? "IT support", input.body, portalUrl(t.id)));
    }
  }
  return comment;
}

/** Marks tickets that went past their response or resolve time and tells the notification channels. Every 30 s. */
export async function sweepSla(now = new Date()) {
  const open = { status: { notIn: ["RESOLVED", "CLOSED"] as TicketStatus[] }, slaPausedAt: null };
  const [response, resolve] = await Promise.all([
    prisma.ticket.findMany({ where: { ...open, firstResponseAt: null, responseBreachedAt: null, responseDueAt: { lt: now } }, take: 200, select: { id: true, number: true, title: true, priority: true } }),
    prisma.ticket.findMany({ where: { ...open, resolveBreachedAt: null, resolveDueAt: { lt: now } }, take: 200, select: { id: true, number: true, title: true, priority: true } }),
  ]);
  if (response.length) await prisma.ticket.updateMany({ where: { id: { in: response.map((t) => t.id) } }, data: { responseBreachedAt: now } });
  if (resolve.length) await prisma.ticket.updateMany({ where: { id: { in: resolve.map((t) => t.id) } }, data: { resolveBreachedAt: now } });
  const lines = [...response.map((t) => `#${t.number} ${t.title} (${t.priority.toLowerCase()}): no reply yet`), ...resolve.map((t) => `#${t.number} ${t.title} (${t.priority.toLowerCase()}): not resolved in time`)];
  if (!lines.length) return 0;
  const { deliver } = await import("@/lib/notify");
  const subject = lines.length === 1 ? `Ticket overdue: ${lines[0]}` : `${lines.length} tickets are overdue`;
  const message = { subject, text: [subject, "", ...lines.slice(0, 30)].join("\n"), html: `<p><strong>${subject.replace(/</g, "&lt;")}</strong></p><ul>${lines.slice(0, 30).map((l) => `<li>${l.replace(/</g, "&lt;")}</li>`).join("")}</ul>` };
  const channels = await prisma.notificationChannel.findMany({ where: { isEnabled: true, minSeverity: { in: ["INFO", "WARNING"] } } });
  for (const c of channels) await deliver(c, message).catch((e) => prisma.notificationChannel.update({ where: { id: c.id }, data: { lastError: String(e).slice(0, 300) } }));
  return lines.length;
}

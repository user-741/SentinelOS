import "server-only";
import nodemailer from "nodemailer";
import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/auth/totp";
import { describeChange } from "@/lib/changes";
import { changesBeforeAlerts } from "@/lib/queries/changes";
import { alertMessage, SEVERITY_RANK, summaryMessage, SUMMARY_OVER, webhookPayload, type Kind, type Message, type NoticeAlert, type Severity } from "@/lib/notify-format";

export type SmtpSettings = { host: string; port: number; secure: boolean; user?: string; password?: string; from: string };
type StoredSmtp = Omit<SmtpSettings, "password"> & { passwordEnc?: string };

export async function getSmtp(): Promise<SmtpSettings | null> {
  const row = await prisma.appSetting.findUnique({ where: { key: "smtp" } });
  if (!row) return null;
  const v = row.value as StoredSmtp;
  return { host: v.host, port: v.port, secure: v.secure, user: v.user, from: v.from, password: v.passwordEnc ? (decryptSecret(v.passwordEnc) ?? undefined) : undefined };
}

/** Saves SMTP settings. An empty password keeps the saved one. */
export async function saveSmtp(s: SmtpSettings) {
  const prev = (await prisma.appSetting.findUnique({ where: { key: "smtp" } }))?.value as StoredSmtp | undefined;
  const value: StoredSmtp = { host: s.host, port: s.port, secure: s.secure, user: s.user || undefined, from: s.from, passwordEnc: s.password ? encryptSecret(s.password) : prev?.passwordEnc };
  await prisma.appSetting.upsert({ where: { key: "smtp" }, update: { value }, create: { key: "smtp", value } });
}

export async function sendEmail(to: string[], m: Message) {
  const smtp = await getSmtp();
  if (!smtp) throw new Error("Set up the email server first (Settings > Notifications)");
  const t = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.password ?? "" } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  await t.sendMail({ from: smtp.from, to: to.join(", "), subject: m.subject, text: m.text, html: m.html });
}

export async function sendWebhook(kind: Exclude<Kind, "EMAIL">, url: string, m: Message) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(webhookPayload(kind, m)), signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`The webhook answered ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`.trim());
}

export async function deliver(channel: { kind: string; target: string }, m: Message) {
  const target = decryptSecret(channel.target);
  if (!target) throw new Error("This channel's address can't be read on this computer. Delete it and add it again.");
  if (channel.kind === "EMAIL") return sendEmail(target.split(",").map((s) => s.trim()).filter(Boolean), m);
  return sendWebhook(channel.kind as Exclude<Kind, "EMAIL">, target, m);
}

/** Sends notifications for alerts that opened (or cleared) since each channel last looked. Called every 30 seconds. */
export async function tickNotifications(now = new Date()) {
  const channels = await prisma.notificationChannel.findMany({ where: { isEnabled: true } });
  if (channels.length === 0) return 0;
  const since = new Date(Math.min(...channels.map((c) => c.cursor.getTime())));
  const [opened, resolved] = await Promise.all([
    prisma.alert.findMany({ where: { detectedAt: { gt: since, lte: now } }, include: { device: { select: { hostname: true } } }, orderBy: { detectedAt: "asc" }, take: 2000 }),
    prisma.alert.findMany({ where: { resolvedAt: { gt: since, lte: now } }, include: { device: { select: { hostname: true } } }, orderBy: { resolvedAt: "asc" }, take: 2000 }),
  ]);
  if (opened.length === 0 && resolved.length === 0) {
    await prisma.notificationChannel.updateMany({ where: { id: { in: channels.map((c) => c.id) } }, data: { cursor: now } });
    return 0;
  }
  // A big batch is sent as one summary, which doesn't list changes, so don't look them up.
  const changes: Awaited<ReturnType<typeof changesBeforeAlerts>> = opened.length <= 50 ? await changesBeforeAlerts(opened) : new Map();
  const toNotice = (a: (typeof opened)[number], isResolved: boolean): NoticeAlert => ({
    id: a.id,
    title: a.title,
    description: a.description,
    severity: a.severity as Severity,
    hostname: a.device.hostname,
    detectedAt: a.detectedAt,
    resolved: isResolved,
    recommendation: a.recommendation,
    changes: isResolved ? undefined : (changes.get(a.id) ?? []).slice(0, 3).map((c) => `${describeChange(c)}${c.likely ? " (likely related)" : ""}`),
  });
  let sent = 0;
  for (const ch of channels) {
    const min = SEVERITY_RANK[ch.minSeverity as Severity];
    const mine = [
      ...opened.filter((a) => a.detectedAt > ch.cursor && SEVERITY_RANK[a.severity as Severity] >= min).map((a) => toNotice(a, false)),
      ...(ch.notifyResolved ? resolved.filter((a) => a.resolvedAt! > ch.cursor && SEVERITY_RANK[a.severity as Severity] >= min).map((a) => toNotice(a, true)) : []),
    ];
    try {
      if (mine.length > SUMMARY_OVER) await deliver(ch, summaryMessage(mine));
      else for (const a of mine) await deliver(ch, alertMessage(a));
      await prisma.notificationChannel.update({ where: { id: ch.id }, data: { cursor: now, ...(mine.length ? { lastSentAt: now, lastError: null } : {}) } });
      sent += mine.length ? 1 : 0;
    } catch (e) {
      // Move on anyway, so one broken channel doesn't resend the same alerts every 30 seconds.
      await prisma.notificationChannel.update({ where: { id: ch.id }, data: { cursor: now, lastError: `${now.toLocaleString("en-AU")}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500) } });
    }
  }
  return sent;
}

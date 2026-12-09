import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { encryptSecret, MissingDataKeyError } from "@/lib/auth/totp";
import { checkWebhookUrl, parseEmails } from "@/lib/notify-format";

const body = z
  .object({
    name: z.string().trim().min(1).max(80),
    kind: z.enum(["EMAIL", "TEAMS", "SLACK", "DISCORD", "WEBHOOK"]),
    target: z.string().trim().min(3).max(2000),
    minSeverity: z.enum(["WARNING", "CRITICAL"]).default("WARNING"),
    notifyResolved: z.boolean().default(false),
  })
  .strict();

/** Adds a place to send alert notifications. Administrators only. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("notifications:manage");
  const input = await parseJson(req, body);
  let target = input.target;
  if (input.kind === "EMAIL") {
    const e = parseEmails(input.target);
    if (!e.ok) throw new HttpError(422, e.error);
    target = e.list.join(", ");
    if (!(await prisma.appSetting.findUnique({ where: { key: "smtp" } }))) throw new HttpError(422, "Set up the email server first");
  } else {
    const bad = checkWebhookUrl(input.target);
    if (bad) throw new HttpError(422, bad);
  }
  let enc: string;
  try {
    enc = encryptSecret(target);
  } catch (e) {
    if (e instanceof MissingDataKeyError) throw new HttpError(503, e.message);
    throw e;
  }
  const ch = await prisma.notificationChannel.create({ data: { name: input.name, kind: input.kind, target: enc, minSeverity: input.minSeverity, notifyResolved: input.notifyResolved } });
  await audit({ actor: user, action: "notification.create", targetType: "NotificationChannel", targetId: ch.id, success: true, ipAddress: await clientIp(), details: { name: ch.name, kind: ch.kind } });
  return NextResponse.json({ id: ch.id }, { status: 201 });
});

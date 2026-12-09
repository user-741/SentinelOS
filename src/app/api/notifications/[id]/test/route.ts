import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";
import { rateLimit } from "@/lib/rate-limit";
import { deliver } from "@/lib/notify";
import { alertMessage } from "@/lib/notify-format";

/** Sends a sample alert to check the channel works. */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const user = await requirePermission("notifications:manage");
  if (!rateLimit(`notifytest:${user.id}`, 10, 60_000).ok) throw new HttpError(429, "Too many tests. Wait a minute.");
  const id = idSchema.parse((await ctx.params).id);
  const ch = await prisma.notificationChannel.findUnique({ where: { id } });
  if (!ch) throw new HttpError(404, "Channel not found");
  const m = alertMessage({
    id: "test",
    title: "Test notification from SentinelOS",
    description: "If you can read this, alerts will arrive here. No action is needed.",
    severity: "WARNING",
    hostname: "Example PC",
    detectedAt: new Date(),
    resolved: false,
    changes: ["Google Chrome updated (131.0 to 132.0)"],
  });
  try {
    await deliver(ch, m);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await prisma.notificationChannel.update({ where: { id }, data: { lastError: `${new Date().toLocaleString("en-AU")}: ${msg}`.slice(0, 500) } });
    await audit({ actor: user, action: "notification.test", targetType: "NotificationChannel", targetId: id, success: false, ipAddress: await clientIp(), details: { name: ch.name, error: msg.slice(0, 200) } });
    throw new HttpError(502, `Sending failed: ${msg}`);
  }
  await prisma.notificationChannel.update({ where: { id }, data: { lastSentAt: new Date(), lastError: null } });
  await audit({ actor: user, action: "notification.test", targetType: "NotificationChannel", targetId: id, success: true, ipAddress: await clientIp(), details: { name: ch.name } });
  return NextResponse.json({ ok: true });
});

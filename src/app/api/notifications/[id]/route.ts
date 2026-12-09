import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const user = await requirePermission("notifications:manage");
  const id = idSchema.parse((await ctx.params).id);
  const input = await parseJson(req, z.object({ isEnabled: z.boolean().optional(), minSeverity: z.enum(["WARNING", "CRITICAL"]).optional(), notifyResolved: z.boolean().optional() }).strict());
  const ch = await prisma.notificationChannel.findUnique({ where: { id } });
  if (!ch) throw new HttpError(404, "Channel not found");
  // Turning it back on doesn't send everything that happened while it was off.
  await prisma.notificationChannel.update({ where: { id }, data: { ...input, ...(input.isEnabled ? { cursor: new Date() } : {}) } });
  await audit({ actor: user, action: "notification.update", targetType: "NotificationChannel", targetId: id, success: true, ipAddress: await clientIp(), details: { name: ch.name, ...input } });
  return NextResponse.json({ ok: true });
});

export const DELETE = handler(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const user = await requirePermission("notifications:manage");
  const id = idSchema.parse((await ctx.params).id);
  const ch = await prisma.notificationChannel.findUnique({ where: { id } });
  if (!ch) throw new HttpError(404, "Channel not found");
  await prisma.notificationChannel.delete({ where: { id } });
  await audit({ actor: user, action: "notification.delete", targetType: "NotificationChannel", targetId: id, success: true, ipAddress: await clientIp(), details: { name: ch.name } });
  return NextResponse.json({ ok: true });
});

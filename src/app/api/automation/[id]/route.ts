import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";
import { nextRun, scheduleOf } from "@/lib/schedule";

type Ctx = { params: Promise<{ id: string }> };

/** Turns an automation on or off. */
export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const user = await requirePermission("automation:manage");
  const id = idSchema.parse((await ctx.params).id);
  const { isEnabled } = await parseJson(req, z.object({ isEnabled: z.boolean() }).strict());
  const w = await prisma.automationWorkflow.findUnique({ where: { id } });
  if (!w) throw new HttpError(404, "Automation not found");
  const now = new Date();
  const sched = scheduleOf(w);
  await prisma.automationWorkflow.update({
    where: { id },
    data: {
      isEnabled,
      // Turning it back on starts fresh: no catch-up runs for time it was off.
      ...(isEnabled ? { alertCursor: now, nextRunAt: sched ? nextRun(sched, now) : null } : {}),
    },
  });
  await audit({ actor: user, action: isEnabled ? "automation.enable" : "automation.disable", targetType: "AutomationWorkflow", targetId: id, success: true, ipAddress: await clientIp(), details: { name: w.name } });
  return NextResponse.json({ ok: true });
});

export const DELETE = handler(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const user = await requirePermission("automation:manage");
  const id = idSchema.parse((await ctx.params).id);
  const w = await prisma.automationWorkflow.findUnique({ where: { id } });
  if (!w) throw new HttpError(404, "Automation not found");
  await prisma.automationWorkflow.delete({ where: { id } });
  await audit({ actor: user, action: "automation.delete", targetType: "AutomationWorkflow", targetId: id, success: true, ipAddress: await clientIp(), details: { name: w.name } });
  return NextResponse.json({ ok: true });
});

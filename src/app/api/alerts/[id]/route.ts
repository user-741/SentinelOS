import { changesTextForAlert } from "@/lib/queries/changes";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { createTicket } from "@/lib/tickets";
import { idSchema } from "@/lib/validation";

const body = z
  .object({
    status: z.enum(["ACKNOWLEDGED", "RESOLVED"]).optional(),
    assigneeId: idSchema.nullable().optional(),
    createTicket: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const PATCH = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const user = await requirePermission("alerts:manage");
  const id = idSchema.parse((await ctx.params).id);
  const input = await parseJson(req, body);
  const alert = await prisma.alert.findUnique({ where: { id }, include: { device: { select: { hostname: true } } } });
  if (!alert) throw new HttpError(404, "Alert not found");
  if (input.assigneeId && !(await prisma.user.findFirst({ where: { id: input.assigneeId, isActive: true } }))) throw new HttpError(422, "That user does not exist");

  let ticketId = alert.ticketId;
  if (input.createTicket && !ticketId) {
    const ticket = await createTicket({
        source: "ALERT",
        quiet: true,
        title: alert.title,
        description: `${alert.description}\n\nSuggested fix: ${alert.recommendation ?? "none given"}\n\n${await changesTextForAlert(alert)}\n\nCreated from an alert detected ${alert.detectedAt.toLocaleString("en-AU")}.`,
        priority: alert.severity === "CRITICAL" ? "HIGH" : "MEDIUM",
        deviceId: alert.deviceId,
        createdById: user.id,
        assigneeId: input.assigneeId ?? alert.assigneeId ?? user.id,
    });
    ticketId = ticket.id;
  }
  const now = new Date();
  await prisma.alert.update({
    where: { id },
    data: {
      status: input.status,
      acknowledgedAt: input.status === "ACKNOWLEDGED" ? now : undefined,
      resolvedAt: input.status === "RESOLVED" ? now : undefined,
      assigneeId: input.assigneeId === undefined ? (input.status === "ACKNOWLEDGED" && !alert.assigneeId ? user.id : undefined) : input.assigneeId,
      ticketId,
    },
  });
  await audit({
    actor: user,
    action: input.status === "RESOLVED" ? "alert.resolve" : input.status === "ACKNOWLEDGED" ? "alert.acknowledge" : input.createTicket ? "alert.ticket" : "alert.assign",
    targetType: "Alert",
    targetId: id,
    deviceId: alert.deviceId,
    success: true,
    ipAddress: await clientIp(),
    details: { title: alert.title, ticketId },
  });
  return NextResponse.json({ ok: true, ticketId });
});

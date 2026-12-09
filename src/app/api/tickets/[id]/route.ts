import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";

const body = z
  .object({
    status: z.enum(["OPEN", "IN_PROGRESS", "WAITING", "ESCALATED", "RESOLVED", "CLOSED"]).optional(),
    priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
    assigneeId: idSchema.nullable().optional(),
    deviceId: idSchema.nullable().optional(),
    resolution: z.string().trim().max(10_000).optional(),
    title: z.string().trim().min(3).max(160).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const PATCH = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const user = await requirePermission("tickets:manage");
  const id = idSchema.parse((await ctx.params).id);
  const input = await parseJson(req, body);
  const before = await prisma.ticket.findUnique({ where: { id } });
  if (!before) throw new HttpError(404, "Ticket not found");
  if (input.status === "RESOLVED" && !input.resolution && !before.resolution) throw new HttpError(422, "Add a short note about how it was resolved");
  if (input.assigneeId && !(await prisma.user.findFirst({ where: { id: input.assigneeId, isActive: true } }))) throw new HttpError(422, "Assignee not found");
  const now = new Date();
  const ticket = await prisma.ticket.update({
    where: { id },
    data: {
      ...input,
      resolvedAt: input.status === "RESOLVED" ? now : input.status && input.status !== "CLOSED" ? null : undefined,
      closedAt: input.status === "CLOSED" ? now : input.status ? null : undefined,
    },
  });
  // Changes become part of the ticket's history.
  const changes = Object.entries(input)
    .filter(([k, v]) => (before as Record<string, unknown>)[k] !== v)
    .map(([k, v]) => `${k}: ${String((before as Record<string, unknown>)[k] ?? "empty")} to ${String(v ?? "empty")}`);
  if (changes.length) await prisma.ticketComment.create({ data: { ticketId: id, authorId: user.id, body: changes.join("\n"), isInternal: true } });
  await audit({ actor: user, action: "ticket.update", targetType: "Ticket", targetId: id, deviceId: ticket.deviceId, success: true, ipAddress: await clientIp(), details: { number: ticket.number, changes } });
  return NextResponse.json({ ticket });
});

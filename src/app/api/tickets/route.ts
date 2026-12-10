import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";

const body = z
  .object({
    title: z.string().trim().min(3).max(160),
    description: z.string().trim().min(1).max(10_000),
    priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
    deviceId: idSchema.nullable().optional(),
    requesterId: idSchema.nullable().optional(),
    assigneeId: idSchema.nullable().optional(),
  })
  .strict();

export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("tickets:manage");
  const input = await parseJson(req, body);
  if (input.deviceId && !(await prisma.device.findUnique({ where: { id: input.deviceId } }))) throw new HttpError(422, "Device not found");
  if (input.assigneeId && !(await prisma.user.findFirst({ where: { id: input.assigneeId, isActive: true } }))) throw new HttpError(422, "Assignee not found");
  if (input.requesterId && !(await prisma.employee.findUnique({ where: { id: input.requesterId } }))) throw new HttpError(422, "Employee not found");
  const ticket = await prisma.ticket.create({ data: { ...input, deviceId: input.deviceId ?? null, requesterId: input.requesterId ?? null, assigneeId: input.assigneeId ?? null, createdById: user.id } });
  await audit({ actor: user, action: "ticket.create", targetType: "Ticket", targetId: ticket.id, deviceId: ticket.deviceId, success: true, ipAddress: await clientIp(), details: { number: ticket.number, title: ticket.title } });
  return NextResponse.json({ ticket }, { status: 201 });
});

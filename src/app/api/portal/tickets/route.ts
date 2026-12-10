import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { requireStaff } from "@/lib/portal";
import { createTicket } from "@/lib/tickets";
import { idSchema } from "@/lib/validation";

const body = z
  .object({
    title: z.string().trim().min(3, "Say in a few words what's wrong").max(160),
    description: z.string().trim().min(1, "Add a few details").max(10_000),
    priority: z.enum(["LOW", "MEDIUM", "HIGH"]).default("MEDIUM"),
    deviceId: idSchema.nullable().optional(),
  })
  .strict();

/** A staff member raises a ticket for themselves. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const { user, employee } = await requireStaff();
  if (!rateLimit(`portal:new:${user.id}`, 20, 3_600_000).ok) throw new HttpError(429, "You've raised a lot of requests in the last hour. Please wait, or call IT.");
  const input = await parseJson(req, body);
  if (input.deviceId && !(await prisma.device.findFirst({ where: { id: input.deviceId, ownerId: employee.id } }))) throw new HttpError(422, "Choose one of your computers");
  const t = await createTicket({ ...input, requesterId: employee.id, createdById: user.id, source: "PORTAL" });
  await audit({ actor: user, action: "ticket.create", targetType: "Ticket", targetId: t.id, deviceId: t.deviceId, success: true, ipAddress: await clientIp(), details: { number: t.number, via: "portal" } });
  return NextResponse.json({ ticket: { id: t.id, number: t.number } }, { status: 201 });
});

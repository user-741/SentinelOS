import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";

export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const user = await requirePermission("tickets:manage");
  const id = idSchema.parse((await ctx.params).id);
  const { body } = await parseJson(req, z.object({ body: z.string().trim().min(1).max(10_000) }).strict());
  if (!(await prisma.ticket.findUnique({ where: { id } }))) throw new HttpError(404, "Ticket not found");
  const c = await prisma.ticketComment.create({ data: { ticketId: id, authorId: user.id, body } });
  await prisma.ticket.update({ where: { id }, data: { updatedAt: new Date() } });
  return NextResponse.json({ comment: c }, { status: 201 });
});

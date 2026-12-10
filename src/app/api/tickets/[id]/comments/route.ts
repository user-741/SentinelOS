import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { requirePermission } from "@/lib/auth/session";
import { addComment } from "@/lib/tickets";
import { idSchema } from "@/lib/validation";

export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const user = await requirePermission("tickets:manage");
  const id = idSchema.parse((await ctx.params).id);
  const { body, toRequester } = await parseJson(req, z.object({ body: z.string().trim().min(1).max(10_000), toRequester: z.boolean().default(false) }).strict());
  const t = await prisma.ticket.findUnique({ where: { id }, select: { requesterId: true } });
  if (!t) throw new HttpError(404, "Ticket not found");
  if (toRequester && !t.requesterId) throw new HttpError(422, "This ticket isn't for anyone yet. Choose who it's for first.");
  const c = await addComment({ ticketId: id, body, isInternal: !toRequester, authorId: user.id });
  return NextResponse.json({ comment: c }, { status: 201 });
});

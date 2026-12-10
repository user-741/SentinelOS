import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { requireStaff, staffTicket } from "@/lib/portal";
import { addComment } from "@/lib/tickets";
import { idSchema } from "@/lib/validation";

/** The requester adds to their ticket. A resolved or waiting ticket opens again. */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const { user, employee } = await requireStaff();
  if (!rateLimit(`portal:comment:${user.id}`, 60, 3_600_000).ok) throw new HttpError(429, "Too many messages. Please wait a little.");
  const t = await staffTicket(employee.id, idSchema.parse((await ctx.params).id));
  const { body } = await parseJson(req, z.object({ body: z.string().trim().min(1).max(10_000) }).strict());
  await addComment({ ticketId: t.id, body, isInternal: false, authorId: user.id, requesterId: employee.id, fromRequester: true });
  return NextResponse.json({ ok: true }, { status: 201 });
});

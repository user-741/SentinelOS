import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp } from "@/lib/auth/session";
import { requireStaff, staffTicket } from "@/lib/portal";
import { addComment, updateTicket } from "@/lib/tickets";
import { idSchema } from "@/lib/validation";

/** The requester confirms it's fixed (closes it) or says it isn't (opens it again). */
export const PATCH = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const { user, employee } = await requireStaff();
  const t = await staffTicket(employee.id, idSchema.parse((await ctx.params).id));
  const { action, note } = await parseJson(req, z.object({ action: z.enum(["close", "reopen"]), note: z.string().trim().max(10_000).optional() }).strict());
  if (action === "close") {
    if (t.status === "CLOSED") throw new HttpError(409, "This ticket is already closed");
    await updateTicket(t.id, { status: "CLOSED" }, { kind: "requester" });
    await addComment({ ticketId: t.id, body: note || "Closed by the requester: it's fixed.", isInternal: false, authorId: user.id, requesterId: employee.id });
  } else {
    if (t.status !== "RESOLVED" && t.status !== "CLOSED") throw new HttpError(409, "This ticket is still open");
    await addComment({ ticketId: t.id, body: note || "Still not fixed.", isInternal: false, authorId: user.id, requesterId: employee.id, fromRequester: true });
  }
  await audit({ actor: user, action: `ticket.${action}`, targetType: "Ticket", targetId: t.id, success: true, ipAddress: await clientIp(), details: { number: t.number, via: "portal" } });
  return NextResponse.json({ ok: true });
});

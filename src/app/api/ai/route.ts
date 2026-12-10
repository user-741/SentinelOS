import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { AiError, draftTicketReply, explainAlert, summariseDevice } from "@/lib/ai";
import { rateLimit } from "@/lib/rate-limit";
import { idSchema } from "@/lib/validation";

const PERMISSION = { alert: "alerts:view", device: "devices:view", ticket: "tickets:manage" } as const;

/** Explains an alert, summarises a PC, or drafts a ticket reply with the local AI model. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const { kind, id } = await parseJson(req, z.object({ kind: z.enum(["alert", "device", "ticket"]), id: idSchema }).strict());
  const user = await requirePermission(PERMISSION[kind]);
  if (!rateLimit(`ai:${user.id}`, 30, 600_000).ok) throw new HttpError(429, "That's a lot of AI requests. Wait a few minutes.");
  try {
    const r = kind === "alert" ? await explainAlert(id) : kind === "device" ? await summariseDevice(id) : await draftTicketReply(id);
    await audit({ actor: user, action: `ai.${kind}`, targetType: kind, targetId: id, success: true, ipAddress: await clientIp(), details: { model: r.model } });
    return NextResponse.json(r);
  } catch (e) {
    if (e instanceof AiError) throw new HttpError(422, e.message);
    throw e;
  }
});

import { NextResponse } from "next/server";
import { assertSameOrigin, handler, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { mailInSchema, saveMailIn } from "@/lib/mail-in";

/** Settings for the helpdesk mailbox that email-to-ticket reads. */
export const PUT = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("settings:manage");
  const s = await parseJson(req, mailInSchema);
  await saveMailIn(s);
  await audit({ actor: user, action: "settings.mailin", success: true, ipAddress: await clientIp(), details: { enabled: s.enabled, host: s.host, user: s.user, acceptUnknown: s.acceptUnknown } });
  return NextResponse.json({ ok: true });
});

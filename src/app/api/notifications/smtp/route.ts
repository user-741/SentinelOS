import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { MissingDataKeyError } from "@/lib/auth/totp";
import { saveSmtp } from "@/lib/notify";

const body = z
  .object({
    host: z.string().trim().min(1).max(253).regex(/^[A-Za-z0-9.-]+$/, "Enter the server name, for example smtp.office365.com"),
    port: z.number().int().min(1).max(65535),
    secure: z.boolean(),
    user: z.string().trim().max(254).optional(),
    password: z.string().max(500).optional(),
    from: z.string().trim().min(3).max(254).regex(/^(.*<)?[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>?$/, "Enter the sender address, for example it-alerts@yourcompany.com"),
  })
  .strict();

/** Saves the email server used for email notifications. The password is encrypted. */
export const PUT = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("notifications:manage");
  const input = await parseJson(req, body);
  try {
    await saveSmtp(input);
  } catch (e) {
    if (e instanceof MissingDataKeyError) throw new HttpError(503, e.message);
    throw e;
  }
  await audit({ actor: user, action: "notification.smtp", success: true, ipAddress: await clientIp(), details: { host: input.host, port: input.port, user: input.user } });
  return NextResponse.json({ ok: true });
});

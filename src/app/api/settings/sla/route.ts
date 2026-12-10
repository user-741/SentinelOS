import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";

const target = z.object({ responseMinutes: z.number().int().min(5).max(60 * 24 * 30), resolveMinutes: z.number().int().min(15).max(60 * 24 * 90) });
const body = z
  .object({
    enabled: z.boolean(),
    targets: z.object({ CRITICAL: target, HIGH: target, MEDIUM: target, LOW: target }),
    hours: z.object({ days: z.array(z.number().int().min(0).max(6)).min(1).max(7), start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }).nullable(),
  })
  .strict();

/** Response and resolve targets per priority, and the working hours the clock runs in. Applies to new tickets. */
export const PUT = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("settings:manage");
  const value = await parseJson(req, body);
  if (value.hours && value.hours.end <= value.hours.start) throw new HttpError(422, "Working hours must end after they start");
  for (const [p, t] of Object.entries(value.targets)) if (t.resolveMinutes < t.responseMinutes) throw new HttpError(422, `${p.toLowerCase()}: the resolve time can't be shorter than the response time`);
  await prisma.appSetting.upsert({ where: { key: "sla" }, update: { value }, create: { key: "sla", value } });
  await audit({ actor: user, action: "settings.sla", success: true, ipAddress: await clientIp(), details: value });
  return NextResponse.json({ ok: true });
});

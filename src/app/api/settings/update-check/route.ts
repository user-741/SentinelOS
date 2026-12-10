import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";

/** Turns the check for new versions on or off. */
export const PUT = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("settings:manage");
  const { enabled } = await parseJson(req, z.object({ enabled: z.boolean() }).strict());
  await prisma.appSetting.upsert({ where: { key: "updateCheck" }, update: { value: { enabled } }, create: { key: "updateCheck", value: { enabled } } });
  await audit({ actor: user, action: enabled ? "settings.updatecheck.on" : "settings.updatecheck.off", success: true, ipAddress: await clientIp() });
  return NextResponse.json({ ok: true });
});

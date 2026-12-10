import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";

/** Staff portal name, emails to requesters, and the "Get IT help" shortcut on managed PCs. */
export const PUT = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("settings:manage");
  const value = await parseJson(req, z.object({ portalTitle: z.string().trim().max(60), emailRequesters: z.boolean(), staffShortcut: z.boolean() }).strict());
  await prisma.appSetting.upsert({ where: { key: "helpdesk" }, update: { value }, create: { key: "helpdesk", value } });
  await audit({ actor: user, action: "settings.helpdesk", success: true, ipAddress: await clientIp(), details: value });
  return NextResponse.json({ ok: true });
});

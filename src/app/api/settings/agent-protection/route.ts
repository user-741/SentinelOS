import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";

/** Turns agent protection on or off for every Windows PC. Agents pick it up at their next check-in. */
export const PUT = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("settings:manage");
  const { enabled } = await parseJson(req, z.object({ enabled: z.boolean() }).strict());
  await prisma.appSetting.upsert({ where: { key: "agentProtection" }, update: { value: { enabled } }, create: { key: "agentProtection", value: { enabled } } });
  await audit({ actor: user, action: enabled ? "settings.agentprotection.on" : "settings.agentprotection.off", success: true, ipAddress: await clientIp() });
  return NextResponse.json({ ok: true });
});

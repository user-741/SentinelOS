import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { REMOTE_TOOLS } from "@/lib/security";

/** The remote-access tools your team uses on purpose, so they don't raise alerts. */
export const PUT = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("settings:manage");
  const { tools } = await parseJson(req, z.object({ tools: z.array(z.enum(REMOTE_TOOLS.map((t) => t.id) as [string, ...string[]])).max(50) }).strict());
  await prisma.appSetting.upsert({ where: { key: "approvedRemoteTools" }, update: { value: tools }, create: { key: "approvedRemoteTools", value: tools } });
  // Close open alerts for tools that are now approved.
  if (tools.length)
    await prisma.alert.updateMany({
      where: { type: "REMOTE_TOOL", status: { not: "RESOLVED" }, OR: tools.map((t) => ({ dedupeKey: { endsWith: `:REMOTE_TOOL:${t}` } })) },
      data: { status: "RESOLVED", resolvedAt: new Date() },
    });
  await audit({ actor: user, action: "security.approved_tools", success: true, ipAddress: await clientIp(), details: { tools } });
  return NextResponse.json({ ok: true });
});

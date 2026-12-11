import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";

/** Makes two-step sign-in compulsory for every console user, or optional again. */
export const PUT = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("settings:manage");
  const { requireTwoStep } = await parseJson(req, z.object({ requireTwoStep: z.boolean() }).strict());
  if (requireTwoStep) {
    const me = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { totpEnabledAt: true } });
    if (!me.totpEnabledAt) throw new HttpError(409, "Set up two-step sign-in for your own account first (Settings, Your account).");
  }
  const row = await prisma.appSetting.findUnique({ where: { key: "security" } });
  const value = { ...((row?.value as object | undefined) ?? {}), requireTwoStep };
  await prisma.appSetting.upsert({ where: { key: "security" }, update: { value }, create: { key: "security", value } });
  await audit({ actor: user, action: requireTwoStep ? "settings.twostep.required" : "settings.twostep.optional", success: true, ipAddress: await clientIp() });
  return NextResponse.json({ ok: true });
});

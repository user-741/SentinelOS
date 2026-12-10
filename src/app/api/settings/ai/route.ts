import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { aiSchema } from "@/lib/ai";

/** Turns the AI assistant on or off and sets which Ollama server and model it uses. */
export const PUT = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("settings:manage");
  const value = await parseJson(req, aiSchema);
  await prisma.appSetting.upsert({ where: { key: "ai" }, update: { value }, create: { key: "ai", value } });
  await audit({ actor: user, action: "settings.ai", success: true, ipAddress: await clientIp(), details: value });
  return NextResponse.json({ ok: true });
});

import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, parseJson, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { normaliseRelayUrl } from "@/lib/relay-url";
import { relaySettings } from "@/lib/relay";

/** The relay's connection status, for the settings page to show while it connects. */
export const GET = handler(async () => {
  await requirePermission("settings:manage");
  return NextResponse.json(await relaySettings());
});

/** Sets or removes the SentinelOS Relay address. The desktop app connects within a few seconds. */
export const PUT = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("settings:manage");
  const { url } = await parseJson(req, z.object({ url: z.string().max(200).nullable() }).strict());
  const clean = url ? normaliseRelayUrl(url) : null;
  if (url && !clean) throw new HttpError(400, "Enter the relay's address, for example https://sentinelos-relay.yourname.workers.dev");
  if (clean) await prisma.appSetting.upsert({ where: { key: "relay" }, update: { value: { url: clean } }, create: { key: "relay", value: { url: clean } } });
  else await prisma.appSetting.deleteMany({ where: { key: { in: ["relay", "relayStatus"] } } });
  await audit({ actor: user, action: clean ? "settings.relay.set" : "settings.relay.off", success: true, ipAddress: await clientIp(), details: clean ? { url: clean } : undefined });
  return NextResponse.json({ ok: true, url: clean });
});

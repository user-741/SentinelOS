import { NextResponse } from "next/server";
import { assertSameOrigin, handler, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { m365Schema, removeM365, saveM365 } from "@/lib/m365";

/** Saves the Microsoft 365 app registration. An empty secret keeps the saved one. */
export const PUT = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("settings:manage");
  const s = await parseJson(req, m365Schema);
  await saveM365(s);
  await audit({ actor: user, action: "settings.m365", success: true, ipAddress: await clientIp(), details: { tenantId: s.tenantId, clientId: s.clientId, cloud: s.cloud, secretChanged: !!s.clientSecret } });
  return NextResponse.json({ ok: true });
});

/** Disconnects Microsoft 365 and forgets the secret. */
export const DELETE = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("settings:manage");
  await removeM365();
  await audit({ actor: user, action: "settings.m365.removed", success: true, ipAddress: await clientIp() });
  return NextResponse.json({ ok: true });
});

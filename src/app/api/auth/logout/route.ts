import { NextResponse } from "next/server";
import { assertSameOrigin, handler } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, destroySession, getCurrentUser, getUserPendingTwoStep } from "@/lib/auth/session";

export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = (await getCurrentUser()) ?? (await getUserPendingTwoStep());
  await destroySession();
  if (user) await audit({ actor: user, action: "auth.logout", success: true, ipAddress: await clientIp() });
  return NextResponse.json({ ok: true });
});

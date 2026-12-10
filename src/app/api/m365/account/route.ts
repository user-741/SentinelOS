import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { can } from "@/lib/auth/rbac";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { accountAction, GraphError, lookupAccount } from "@/lib/m365";
import { explainCloudAccount } from "@/lib/m365-explain";
import { rateLimit } from "@/lib/rate-limit";

const upnSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9._%+'-]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,}$/, "Enter the address they sign in with, like jane@example.com");

const asHttp = (e: unknown): never => {
  if (e instanceof GraphError) throw new HttpError(e.status >= 500 ? 502 : e.status === 404 ? 404 : 422, e.message);
  throw e;
};

/** Looks up a Microsoft 365 account and explains what could stop them signing in. */
export const GET = handler(async (req: Request) => {
  const user = await requirePermission("commands:execute");
  if (!rateLimit(`m365:${user.id}`, 120, 60_000).ok) throw new HttpError(429, "Too many lookups. Wait a minute.");
  const upn = upnSchema.parse(new URL(req.url).searchParams.get("upn") ?? "");
  const account = await lookupAccount(upn).catch(asHttp);
  await audit({ actor: user, action: "m365.account.check", targetType: "CloudAccount", targetId: upn, success: true, ipAddress: await clientIp(), details: { found: account.found } });
  return NextResponse.json({ account, ...explainCloudAccount(account) });
});

/**
 * Unblock sign-in or sign out everywhere (technicians), or block sign-in (administrators).
 * Never touches passwords.
 */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("commands:execute");
  const { upn, action, confirm } = await parseJson(req, z.object({ upn: upnSchema, action: z.enum(["block", "unblock", "revoke"]), confirm: z.literal(true) }).strict());
  if (action === "block" && !can(user.role, "commands:destructive")) throw new HttpError(403, "Only administrators can block sign-in");
  const account = await lookupAccount(upn).catch(asHttp);
  if (!account.found || !account.id) throw new HttpError(404, "Account not found");
  if (account.onPremisesSyncEnabled && action !== "revoke") throw new HttpError(422, "This account is synced from Active Directory, so enable or disable it there (Directory). It syncs to Microsoft 365 within about 30 minutes.");
  try {
    await accountAction(account.id, action);
  } catch (e) {
    await audit({ actor: user, action: `m365.account.${action}`, targetType: "CloudAccount", targetId: upn, success: false, ipAddress: await clientIp(), details: { error: e instanceof Error ? e.message : String(e) } });
    asHttp(e);
  }
  await audit({ actor: user, action: `m365.account.${action}`, targetType: "CloudAccount", targetId: upn, success: true, ipAddress: await clientIp() });
  const after = await lookupAccount(upn).catch(() => account);
  return NextResponse.json({ account: after, ...explainCloudAccount(after) });
});

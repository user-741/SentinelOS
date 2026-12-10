import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/auth/totp";
import { graphErrorText, methodNames, type CloudAccount } from "@/lib/m365-explain";

/**
 * Microsoft 365 / Entra ID through Microsoft Graph, with an app registration (client credentials).
 * Least privilege: User.Read.All, AuditLog.Read.All (last sign-in), UserAuthenticationMethod.Read.All
 * (MFA methods), User.EnableDisableAccount.All (block / unblock) and User.RevokeSessions.All.
 * Optional: IdentityRiskyUser.Read.All. Passwords are never read or set.
 */
export const M365_PERMISSIONS = [
  { name: "User.Read.All", why: "find accounts and their licences" },
  { name: "AuditLog.Read.All", why: "last sign-in time (needs Entra ID P1)" },
  { name: "UserAuthenticationMethod.Read.All", why: "which MFA methods are set up" },
  { name: "User.EnableDisableAccount.All", why: "block and unblock sign-in" },
  { name: "User.RevokeSessions.All", why: "sign someone out everywhere" },
  { name: "IdentityRiskyUser.Read.All", why: "optional: risky sign-in flags (needs Entra ID P2)" },
];

export const CLOUDS = {
  global: { login: "https://login.microsoftonline.com", graph: "https://graph.microsoft.com" },
  usgov: { login: "https://login.microsoftonline.us", graph: "https://graph.microsoft.us" },
  china: { login: "https://login.chinacloudapi.cn", graph: "https://microsoftgraph.chinacloudapi.cn" },
} as const;

export const m365Schema = z
  .object({
    tenantId: z.string().trim().regex(/^([0-9a-f-]{36}|[A-Za-z0-9.-]+\.[A-Za-z]{2,})$/i, "Enter the tenant ID (a GUID) or your onmicrosoft.com domain"),
    clientId: z.string().trim().regex(/^[0-9a-f-]{36}$/i, "Enter the application (client) ID"),
    clientSecret: z.string().max(500).optional(),
    cloud: z.enum(["global", "usgov", "china"]).default("global"),
  })
  .strict();
export type M365Settings = z.infer<typeof m365Schema>;
type Stored = Omit<M365Settings, "clientSecret"> & { secretEnc?: string };

export async function getM365(): Promise<(M365Settings & { hasSecret: boolean }) | null> {
  const v = (await prisma.appSetting.findUnique({ where: { key: "m365" } }))?.value as Stored | undefined;
  if (!v) return null;
  const secret = v.secretEnc ? (decryptSecret(v.secretEnc) ?? undefined) : undefined;
  return { tenantId: v.tenantId, clientId: v.clientId, cloud: v.cloud ?? "global", clientSecret: secret, hasSecret: !!secret };
}

export async function saveM365(s: M365Settings) {
  const prev = (await prisma.appSetting.findUnique({ where: { key: "m365" } }))?.value as Stored | undefined;
  const value: Stored = { tenantId: s.tenantId, clientId: s.clientId, cloud: s.cloud, secretEnc: s.clientSecret ? encryptSecret(s.clientSecret) : prev?.secretEnc };
  await prisma.appSetting.upsert({ where: { key: "m365" }, update: { value }, create: { key: "m365", value } });
  tokenCache = null;
}

export async function removeM365() {
  await prisma.appSetting.deleteMany({ where: { key: "m365" } });
  tokenCache = null;
}

/** Endpoints; SENTINEL_GRAPH_URL / SENTINEL_LOGIN_URL replace them only for automated tests. */
function endpoints(cloud: keyof typeof CLOUDS) {
  return { login: process.env.SENTINEL_LOGIN_URL || CLOUDS[cloud].login, graph: process.env.SENTINEL_GRAPH_URL || CLOUDS[cloud].graph };
}

export class GraphError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let tokenCache: { key: string; token: string; expires: number } | null = null;

async function token(s: M365Settings): Promise<string> {
  const key = `${s.tenantId}|${s.clientId}|${s.cloud}`;
  if (tokenCache && tokenCache.key === key && tokenCache.expires > Date.now() + 60_000) return tokenCache.token;
  if (!s.clientSecret) throw new GraphError(422, "Add the client secret in Settings > Microsoft 365.");
  const e = endpoints(s.cloud);
  const res = await fetch(`${e.login}/${encodeURIComponent(s.tenantId)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: s.clientId, client_secret: s.clientSecret, scope: `${e.graph}/.default`, grant_type: "client_credentials" }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!res) throw new GraphError(502, "Couldn't reach Microsoft. Check this computer's internet connection.");
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !j.access_token) {
    const d = j.error_description ?? "";
    if (/AADSTS7000215|AADSTS7000222/.test(d)) throw new GraphError(401, "The client secret is wrong or has expired. Create a new one in Entra ID and save it here.");
    if (/AADSTS700016/.test(d)) throw new GraphError(401, "No app with that client ID exists in this tenant.");
    if (/AADSTS90002|AADSTS900023/.test(d)) throw new GraphError(401, "That tenant wasn't found. Check the tenant ID.");
    throw new GraphError(401, d ? `Microsoft refused the sign-in: ${d.split("\r\n")[0]}` : "Microsoft refused the app's sign-in.");
  }
  tokenCache = { key, token: j.access_token, expires: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return j.access_token;
}

async function graph<T>(s: M365Settings, method: string, path: string, body?: unknown): Promise<T> {
  const e = endpoints(s.cloud);
  const res = await fetch(`${e.graph}/v1.0${path}`, {
    method,
    headers: { authorization: `Bearer ${await token(s)}`, ...(body ? { "content-type": "application/json" } : {}), ConsistencyLevel: "eventual" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!res) throw new GraphError(502, "Couldn't reach Microsoft Graph.");
  if (res.status === 204) return undefined as T;
  const j = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
  if (!res.ok) throw new GraphError(res.status, graphErrorText(res.status, j.error?.code, j.error?.message));
  return j as T;
}

async function configured() {
  const s = await getM365();
  if (!s) throw new GraphError(422, "Connect Microsoft 365 first (Settings > Microsoft 365).");
  return s;
}

/** Checks the connection and the read permission. */
export async function testM365(s: M365Settings) {
  tokenCache = null;
  const r = await graph<{ value: unknown[] }>(s, "GET", "/users?$top=1&$select=id");
  return `Connected. The app can read users${r.value.length ? "" : " (none found)"}.`;
}

/** Reads one account. Parts that need a missing permission or licence are reported, not fatal. */
export async function lookupAccount(upn: string): Promise<CloudAccount> {
  const s = await configured();
  type U = { id: string; displayName: string; userPrincipalName: string; accountEnabled: boolean; onPremisesSyncEnabled: boolean | null; lastPasswordChangeDateTime: string | null; passwordPolicies: string | null; signInActivity?: { lastSignInDateTime?: string | null; lastSuccessfulSignInDateTime?: string | null } };
  const select = "id,displayName,userPrincipalName,accountEnabled,onPremisesSyncEnabled,lastPasswordChangeDateTime,passwordPolicies";
  const path = (extra = "") => `/users/${encodeURIComponent(upn)}?$select=${select}${extra}`;
  const unavailable: string[] = [];
  let u: U;
  try {
    u = await graph<U>(s, "GET", path(",signInActivity"));
  } catch (e) {
    if (e instanceof GraphError && e.status === 404) return { found: false, upn };
    if (!(e instanceof GraphError) || e.status !== 403) throw e;
    // Last sign-in needs AuditLog.Read.All and Entra ID P1; carry on without it.
    try {
      u = await graph<U>(s, "GET", path());
    } catch (e2) {
      if (e2 instanceof GraphError && e2.status === 404) return { found: false, upn };
      throw e2;
    }
    unavailable.push("sign-in activity");
  }
  const [licences, methods, risk] = await Promise.all([
    graph<{ value: { skuPartNumber: string }[] }>(s, "GET", `/users/${u.id}/licenseDetails`).then((r) => r.value.map((l) => l.skuPartNumber)).catch(() => (unavailable.push("licences"), null)),
    graph<{ value: { "@odata.type"?: string }[] }>(s, "GET", `/users/${u.id}/authentication/methods`).then((r) => methodNames(r.value)).catch(() => (unavailable.push("sign-in methods"), null)),
    graph<{ riskLevel?: string; riskState?: string }>(s, "GET", `/identityProtection/riskyUsers/${u.id}`).catch(() => null),
  ]);
  return {
    found: true,
    upn: u.userPrincipalName,
    id: u.id,
    displayName: u.displayName,
    accountEnabled: u.accountEnabled,
    onPremisesSyncEnabled: u.onPremisesSyncEnabled,
    lastSignIn: u.signInActivity ? (u.signInActivity.lastSuccessfulSignInDateTime ?? u.signInActivity.lastSignInDateTime ?? null) : unavailable.includes("sign-in activity") ? undefined : null,
    lastPasswordChange: u.lastPasswordChangeDateTime,
    passwordNeverExpires: (u.passwordPolicies ?? "").includes("DisablePasswordExpiration"),
    licenses: licences ?? undefined,
    mfaMethods: methods,
    riskLevel: risk?.riskLevel ?? null,
    riskState: risk?.riskState ?? null,
    unavailable,
  };
}

/** Block or unblock sign-in, or sign the user out of every session. */
export async function accountAction(userId: string, action: "block" | "unblock" | "revoke") {
  const s = await configured();
  if (action === "revoke") await graph(s, "POST", `/users/${encodeURIComponent(userId)}/revokeSignInSessions`);
  else await graph(s, "PATCH", `/users/${encodeURIComponent(userId)}`, { accountEnabled: action === "unblock" });
}

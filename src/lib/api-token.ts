import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { can, type Permission } from "@/lib/auth/rbac";
import { getCurrentUser, getUserPendingTwoStep, twoStepRequired, type CurrentUser } from "@/lib/auth/session";
import { HttpError } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";

/** Tokens look like sos_<8 visible>_<secret>. Only a SHA-256 hash is stored. */
export function newApiToken() {
  const prefix = randomBytes(6).toString("base64url").slice(0, 8);
  const token = `sos_${prefix}_${randomBytes(24).toString("base64url")}`;
  return { token, prefix: `sos_${prefix}`, hash: createHash("sha256").update(token).digest("hex") };
}

/**
 * The caller of a read-only API request: an API token (Authorization: Bearer sos_...) or a
 * signed-in browser session. Tokens act with their owner's role, and only for reading.
 */
export async function apiCaller(req: Request, permission: Permission): Promise<CurrentUser & { via: "token" | "session" }> {
  const auth = req.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) {
    const token = auth.slice(7).trim();
    if (!/^sos_[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]{20,}$/.test(token)) throw new HttpError(401, "Invalid API token");
    const row = await prisma.apiToken.findUnique({ where: { tokenHash: createHash("sha256").update(token).digest("hex") }, include: { user: { include: { role: true } } } });
    if (!row || row.revokedAt || (row.expiresAt && row.expiresAt < new Date()) || !row.user.isActive) throw new HttpError(401, "Invalid or expired API token");
    if (!rateLimit(`apitoken:${row.id}`, 600, 60_000).ok) throw new HttpError(429, "Rate limit: 600 requests a minute per token");
    if (!can(row.user.role.name, permission)) throw new HttpError(403, "This token's owner doesn't have permission for that");
    if (!row.user.totpEnabledAt && (await twoStepRequired())) throw new HttpError(403, "Two-step sign-in is required, and this token's owner hasn't set it up");
    if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) await prisma.apiToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
    return { id: row.user.id, email: row.user.email, name: row.user.name, role: row.user.role.name as CurrentUser["role"], sessionId: `token:${row.id}`, via: "token" };
  }
  const user = await getCurrentUser();
  if (!user) {
    if (await getUserPendingTwoStep()) throw new HttpError(403, "Set up two-step sign-in first. Your administrator requires it.");
    throw new HttpError(401, "Send an API token: Authorization: Bearer sos_...");
  }
  if (!can(user.role, permission)) throw new HttpError(403, "You do not have permission to do that");
  return { ...user, via: "session" };
}

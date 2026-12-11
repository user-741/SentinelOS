import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { AuthError, can, type Permission, type Role } from "./rbac";

export const SESSION_COOKIE = "sentinel_session";

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  sessionId: string;
  /** Two-step sign-in is required for console users and this user hasn't set it up yet. */
  needsTwoStep?: boolean;
};

/** Whether an administrator made two-step sign-in compulsory for console users (Settings). */
export const twoStepRequired = cache(async (): Promise<boolean> => {
  const row = await prisma.appSetting.findUnique({ where: { key: "security" } });
  return (row?.value as { requireTwoStep?: boolean } | undefined)?.requireTwoStep === true;
});

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
}

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const { SESSION_TTL_HOURS, COOKIE_SECURE } = env();
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600_000);
  const h = await headers();
  await prisma.session.create({
    data: {
      tokenHash: hashToken(token),
      userId,
      expiresAt,
      ipAddress: await clientIp(),
      userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
    },
  });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: COOKIE_SECURE,
    path: "/",
    expires: expiresAt,
  });
}

/**
 * The signed-in user for this request, enforcing absolute and idle expiry. Null as well when
 * two-step sign-in is compulsory and they haven't set it up: then nothing in the console loads for
 * them. Only the setup page and its API use getUserPendingTwoStep.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const user = await loadSessionUser();
  return user && !user.needsTwoStep ? user : null;
});

/** The signed-in user who still has to set up compulsory two-step sign-in, or null. */
export const getUserPendingTwoStep = cache(async (): Promise<CurrentUser | null> => {
  const user = await loadSessionUser();
  return user?.needsTwoStep ? user : null;
});

const loadSessionUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: { role: true } } },
  });
  if (!session) return null;
  const now = Date.now();
  const idleLimit = env().SESSION_IDLE_MINUTES * 60_000;
  if (session.expiresAt.getTime() < now || now - session.lastSeenAt.getTime() > idleLimit || !session.user.isActive) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  // Touch at most once a minute to limit writes.
  if (now - session.lastSeenAt.getTime() > 60_000) {
    await prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  }
  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    role: session.user.role.name as Role,
    sessionId: session.id,
    needsTwoStep: session.user.role.name !== "STAFF" && !session.user.totpEnabledAt && (await twoStepRequired()),
  };
});

export async function destroySession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  store.delete(SESSION_COOKIE);
}

/** For route handlers: throws AuthError when not signed in or not permitted. */
export async function requirePermission(permission: Permission): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    if (await getUserPendingTwoStep()) throw new AuthError(403, "Set up two-step sign-in first. Your administrator requires it.");
    throw new AuthError(401, "Not signed in");
  }
  if (!can(user.role, permission)) throw new AuthError(403, "You do not have permission to do that");
  return user;
}

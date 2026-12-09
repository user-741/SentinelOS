import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { dummyHash, verifyPassword } from "@/lib/auth/password";
import { clientIp, createSession } from "@/lib/auth/session";
import { clearRateLimit, rateLimit } from "@/lib/rate-limit";

const body = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(128),
});

const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const GENERIC = "Invalid email or password.";

export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const ip = (await clientIp()) ?? "unknown";
  const byIp = rateLimit(`login:ip:${ip}`, 20, 15 * 60_000);
  if (!byIp.ok) {
    return NextResponse.json({ error: "Too many sign-in attempts. Try again later." }, { status: 429, headers: { "Retry-After": String(byIp.retryAfterSec) } });
  }

  const { email, password } = await parseJson(req, body);
  const byEmail = rateLimit(`login:email:${email}`, 8, 15 * 60_000);
  if (!byEmail.ok) {
    return NextResponse.json({ error: "Too many sign-in attempts. Try again later." }, { status: 429, headers: { "Retry-After": String(byEmail.retryAfterSec) } });
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    await verifyPassword(password, dummyHash());
    await audit({ actorEmail: email, action: "auth.login", success: false, ipAddress: ip, details: { reason: "unknown_user" } });
    return NextResponse.json({ error: GENERIC }, { status: 401 });
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await audit({ actor: user, action: "auth.login", success: false, ipAddress: ip, details: { reason: "locked" } });
    return NextResponse.json({ error: "This account is temporarily locked after repeated failed attempts." }, { status: 423 });
  }

  const ok = user.isActive && (await verifyPassword(password, user.passwordHash));
  if (!ok) {
    const failures = user.failedLoginCount + 1;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: failures >= MAX_FAILURES ? 0 : failures,
        lockedUntil: failures >= MAX_FAILURES ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
      },
    });
    await audit({
      actor: user,
      action: "auth.login",
      success: false,
      ipAddress: ip,
      details: { reason: user.isActive ? "bad_password" : "inactive", lockout: failures >= MAX_FAILURES },
    });
    return NextResponse.json({ error: GENERIC }, { status: 401 });
  }

  await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
  clearRateLimit(`login:email:${email}`);
  await createSession(user.id);
  await audit({ actor: user, action: "auth.login", success: true, ipAddress: ip });
  return NextResponse.json({ ok: true });
});

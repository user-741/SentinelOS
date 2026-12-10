import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { dummyHash, verifyPassword } from "@/lib/auth/password";
import { clientIp, createSession } from "@/lib/auth/session";
import { clearRateLimit, rateLimit } from "@/lib/rate-limit";
import { decryptSecret, useRecoveryCode, verifyTotp } from "@/lib/auth/totp";

const body = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(128),
  /** 6-digit code from the authenticator app, when two-step sign-in is on. */
  code: z.string().trim().max(12).optional(),
  /** One of the account's recovery codes, instead of `code`. */
  recoveryCode: z.string().trim().max(32).optional(),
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

  const { email, password, code, recoveryCode } = await parseJson(req, body);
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

  const passwordOk = user.isActive && (await verifyPassword(password, user.passwordHash));

  // Two-step sign-in: the password was right, now a code from the authenticator app (or a recovery code) is needed.
  let secondStep: { ok: true; step?: number; remainingCodes?: string[] } | { ok: false; reason: string } = { ok: true };
  if (passwordOk && user.totpEnabledAt) {
    if (!code && !recoveryCode) return NextResponse.json({ mfaRequired: true });
    if (recoveryCode) {
      const remaining = useRecoveryCode(user.recoveryCodeHashes, recoveryCode);
      secondStep = remaining ? { ok: true, remainingCodes: remaining } : { ok: false, reason: "bad_recovery_code" };
    } else {
      const secret = user.totpSecret ? decryptSecret(user.totpSecret) : null;
      if (!secret) secondStep = { ok: false, reason: "key_unreadable" };
      else {
        const step = verifyTotp(secret, code!, user.totpLastStep);
        secondStep = step === null ? { ok: false, reason: "bad_code" } : { ok: true, step };
      }
    }
  }

  const ok = passwordOk && secondStep.ok;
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
      details: { reason: !secondStep.ok ? secondStep.reason : user.isActive ? "bad_password" : "inactive", lockout: failures >= MAX_FAILURES },
    });
    if (passwordOk && !secondStep.ok) {
      const message =
        secondStep.reason === "key_unreadable"
          ? "This account's two-step key can't be read on this computer (for example after restoring a backup). Sign in with a recovery code, or ask an administrator to turn two-step sign-in off for you."
          : secondStep.reason === "bad_recovery_code"
            ? "That recovery code isn't valid or has already been used."
            : "That code isn't right. Check the time on your phone is set automatically, then try the newest code.";
      return NextResponse.json({ error: message, mfaRequired: true }, { status: 401 });
    }
    return NextResponse.json({ error: GENERIC }, { status: 401 });
  }

  const used: { step?: number; remainingCodes?: string[] } = secondStep.ok ? secondStep : {};
  await prisma.user.update({
    where: { id: user.id },
    data: {
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
      ...(used.step !== undefined ? { totpLastStep: used.step } : {}),
      ...(used.remainingCodes ? { recoveryCodeHashes: used.remainingCodes } : {}),
    },
  });
  clearRateLimit(`login:email:${email}`);
  await createSession(user.id);
  const recoveryLeft = used.remainingCodes?.length;
  await audit({ actor: user, action: "auth.login", success: true, ipAddress: ip, details: user.totpEnabledAt ? { twoStep: recoveryLeft === undefined ? "app" : "recovery_code", recoveryCodesLeft: recoveryLeft } : undefined });
  const isStaff = (await prisma.role.findUnique({ where: { id: user.roleId }, select: { name: true } }))?.name === "STAFF";
  return NextResponse.json({ ok: true, recoveryCodesLeft: recoveryLeft, portal: isStaff });
});

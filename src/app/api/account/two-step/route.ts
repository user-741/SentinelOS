import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { verifyPassword } from "@/lib/auth/password";
import { clientIp, getCurrentUser as signedInUser, getUserPendingTwoStep, twoStepRequired } from "@/lib/auth/session";

/** Also for people who must set up two-step sign-in before anything else. */
const getCurrentUser = async () => (await signedInUser()) ?? (await getUserPendingTwoStep());
import { rateLimit } from "@/lib/rate-limit";
import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateSecret,
  hashRecoveryCode,
  MissingDataKeyError,
  otpauthUri,
  verifyTotp,
} from "@/lib/auth/totp";

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("confirm"), code: z.string().trim().max(12) }),
  z.object({ action: z.literal("disable"), password: z.string().min(1).max(128) }),
  z.object({ action: z.literal("new-recovery-codes"), password: z.string().min(1).max(128) }),
]);

/** Status of two-step sign-in for the signed-in user. */
export const GET = handler(async () => {
  const me = await getCurrentUser();
  if (!me) throw new HttpError(401, "Not signed in");
  const u = await prisma.user.findUniqueOrThrow({ where: { id: me.id }, select: { totpEnabledAt: true, recoveryCodeHashes: true } });
  return NextResponse.json({ enabled: !!u.totpEnabledAt, enabledAt: u.totpEnabledAt, recoveryCodesLeft: u.recoveryCodeHashes.length });
});

/**
 * start: creates a new key and returns it with a QR code (not active yet).
 * confirm: checks a code from the app, turns two-step on and returns recovery codes (shown once).
 * disable / new-recovery-codes: need the account password.
 */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const me = await getCurrentUser();
  if (!me) throw new HttpError(401, "Not signed in");
  if (!rateLimit(`twostep:${me.id}`, 10, 15 * 60_000).ok) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");
  const input = await parseJson(req, body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id } });
  const ip = await clientIp();

  try {
    if (input.action === "start") {
      if (user.totpEnabledAt) throw new HttpError(409, "Two-step sign-in is already on");
      const secret = generateSecret();
      await prisma.user.update({ where: { id: me.id }, data: { totpPendingSecret: encryptSecret(secret) } });
      const uri = otpauthUri(secret, user.email);
      const qrSvg = await QRCode.toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });
      return NextResponse.json({ secret, uri, qrSvg });
    }

    if (input.action === "confirm") {
      const pending = user.totpPendingSecret ? decryptSecret(user.totpPendingSecret) : null;
      if (!pending) throw new HttpError(409, "Start setup again: the setup key has expired");
      const step = verifyTotp(pending, input.code);
      if (step === null) {
        await audit({ actor: me, action: "account.twostep.enable", success: false, ipAddress: ip, details: { reason: "bad_code" } });
        throw new HttpError(422, "That code isn't right. Make sure your phone's time is set automatically, then enter the newest code.");
      }
      const codes = generateRecoveryCodes();
      await prisma.user.update({
        where: { id: me.id },
        data: { totpSecret: user.totpPendingSecret, totpPendingSecret: null, totpEnabledAt: new Date(), totpLastStep: step, recoveryCodeHashes: codes.map(hashRecoveryCode) },
      });
      // Sign out other sessions so they have to pass the new second step.
      await prisma.session.deleteMany({ where: { userId: me.id, id: { not: me.sessionId } } });
      await audit({ actor: me, action: "account.twostep.enable", success: true, ipAddress: ip });
      return NextResponse.json({ ok: true, recoveryCodes: codes });
    }

    // disable / new-recovery-codes
    if (!user.totpEnabledAt) throw new HttpError(409, "Two-step sign-in is off");
    if (!(await verifyPassword(input.password, user.passwordHash))) {
      await audit({ actor: me, action: `account.twostep.${input.action === "disable" ? "disable" : "recovery_codes"}`, success: false, ipAddress: ip, details: { reason: "bad_password" } });
      throw new HttpError(400, "Password is incorrect");
    }
    if (input.action === "disable") {
      if (me.role !== "STAFF" && (await twoStepRequired())) throw new HttpError(409, "Two-step sign-in is required for everyone, so it can't be turned off. An administrator can change this in Settings.");
      await prisma.user.update({ where: { id: me.id }, data: { totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodeHashes: [] } });
      await audit({ actor: me, action: "account.twostep.disable", success: true, ipAddress: ip });
      return NextResponse.json({ ok: true });
    }
    const codes = generateRecoveryCodes();
    await prisma.user.update({ where: { id: me.id }, data: { recoveryCodeHashes: codes.map(hashRecoveryCode) } });
    await audit({ actor: me, action: "account.twostep.recovery_codes", success: true, ipAddress: ip });
    return NextResponse.json({ ok: true, recoveryCodes: codes });
  } catch (e) {
    if (e instanceof MissingDataKeyError) throw new HttpError(503, e.message);
    throw e;
  }
});

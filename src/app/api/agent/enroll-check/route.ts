import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { handler, HttpError, parseJson } from "@/lib/api";
import { clientIp } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";

const body = z.object({ token: z.string().min(10).max(200) }).strict();

/**
 * Lets install.ps1 check its install command before it unlocks a protected agent for a reinstall,
 * so an install command that SentinelOS didn't issue can't be used to get round agent protection.
 * Doesn't use the token up.
 */
export const POST = handler(async (req: Request) => {
  const ip = (await clientIp()) ?? "unknown";
  if (!rateLimit(`enroll-check:${ip}`, 20, 15 * 60_000).ok) throw new HttpError(429, "Too many attempts");
  const { token } = await parseJson(req, body);
  const t = await prisma.enrollmentToken.findUnique({ where: { tokenHash: createHash("sha256").update(token).digest("hex") } });
  const valid = !!t && !t.revokedAt && t.expiresAt > new Date() && t.useCount < t.maxUses;
  return NextResponse.json({ valid });
});

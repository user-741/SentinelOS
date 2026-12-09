import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { hashPassword, validatePasswordStrength } from "@/lib/auth/password";
import { clientIp, createSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";

const body = z
  .object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(12).max(128),
  })
  .strict();

/**
 * First-run only: creates the first administrator when the system has no users.
 * Permanently unavailable once any account exists.
 */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const ip = (await clientIp()) ?? "unknown";
  if (!rateLimit(`setup:${ip}`, 10, 15 * 60_000).ok) throw new HttpError(429, "Too many attempts. Try again later.");
  const input = await parseJson(req, body);
  const weak = validatePasswordStrength(input.password);
  if (weak) throw new HttpError(422, weak);

  const role = await prisma.role.findUnique({ where: { name: "ADMIN" } });
  if (!role) throw new HttpError(503, "The database has not been initialised yet.");

  // Serialise concurrent attempts so only one first admin can ever be created.
  const user = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(424242)`;
    if ((await tx.user.count()) > 0) return null;
    return tx.user.create({
      data: { name: input.name, email: input.email, roleId: role.id, passwordHash: await hashPassword(input.password) },
      select: { id: true, email: true },
    });
  });
  if (!user) throw new HttpError(409, "Setup has already been completed. Sign in instead.");

  await audit({ actor: user, action: "setup.first_admin", targetType: "User", targetId: user.id, success: true, ipAddress: ip });
  await createSession(user.id);
  return NextResponse.json({ ok: true }, { status: 201 });
});

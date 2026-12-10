import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { newApiToken } from "@/lib/api-token";

/** Your API tokens (never the token itself). */
export const GET = handler(async () => {
  const user = await requirePermission("reports:export");
  const tokens = await prisma.apiToken.findMany({ where: { userId: user.id, revokedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, prefix: true, createdAt: true, lastUsedAt: true, expiresAt: true } });
  return NextResponse.json({ tokens });
});

/** Creates a read-only API token. The token is shown once. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("reports:export");
  const input = await parseJson(req, z.object({ name: z.string().trim().min(1).max(80), expiresInDays: z.union([z.literal(30), z.literal(90), z.literal(365), z.null()]) }).strict());
  if ((await prisma.apiToken.count({ where: { userId: user.id, revokedAt: null } })) >= 20) throw new HttpError(422, "You have 20 tokens. Revoke one first.");
  const t = newApiToken();
  const row = await prisma.apiToken.create({
    data: { name: input.name, prefix: t.prefix, tokenHash: t.hash, userId: user.id, expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null },
  });
  await audit({ actor: user, action: "apitoken.create", targetType: "ApiToken", targetId: row.id, success: true, ipAddress: await clientIp(), details: { name: row.name, prefix: row.prefix, expiresAt: row.expiresAt } });
  return NextResponse.json({ id: row.id, token: t.token }, { status: 201 });
});

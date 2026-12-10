import { NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { agentEndpoint } from "@/lib/agent-config";
import { buildEnrollCmdFile, buildEnrollCommand, buildShellEnrollCommand } from "@/lib/agent-command";

const body = z
  .object({
    label: z.string().trim().max(80).optional(),
    expiresInHours: z.coerce.number().int().min(1).max(168).default(24),
    maxUses: z.coerce.number().int().min(1).max(500).default(1),
  })
  .strict();

function shellCommand(endpoint: Parameters<typeof buildShellEnrollCommand>[0], token: string) {
  try {
    return buildShellEnrollCommand(endpoint, token);
  } catch {
    return null;
  }
}

/** Creates an enrollment code and returns the install command. The raw token is shown once. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("enrollment:manage");
  const input = await parseJson(req, body);
  const endpoint = agentEndpoint();
  if (!endpoint) throw new HttpError(503, "Device enrollment is not configured. Set SENTINEL_AGENT_URLS, or use the SentinelOS desktop app.");
  const token = `set_${randomBytes(24).toString("base64url")}`;
  const row = await prisma.enrollmentToken.create({
    data: {
      tokenHash: createHash("sha256").update(token).digest("hex"),
      label: input.label || `Added by ${user.name}`,
      createdById: user.id,
      expiresAt: new Date(Date.now() + input.expiresInHours * 3_600_000),
      maxUses: input.maxUses,
    },
  });
  await audit({ actor: user, action: "enrollment.token.create", targetType: "EnrollmentToken", targetId: row.id, success: true, ipAddress: await clientIp(), details: { label: row.label, maxUses: row.maxUses, expiresAt: row.expiresAt.toISOString() } });
  return NextResponse.json(
    { id: row.id, expiresAt: row.expiresAt, maxUses: row.maxUses, command: buildEnrollCommand(endpoint, token), cmdFile: buildEnrollCmdFile(endpoint, token), shellCommand: shellCommand(endpoint, token), addresses: endpoint.urls },
    { status: 201 }
  );
});

export const GET = handler(async () => {
  await requirePermission("enrollment:manage");
  const tokens = await prisma.enrollmentToken.findMany({
    where: { revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    select: { id: true, label: true, expiresAt: true, maxUses: true, useCount: true, createdAt: true },
  });
  return NextResponse.json({ tokens: tokens.filter((t) => t.useCount < t.maxUses) });
});

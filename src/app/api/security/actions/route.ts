import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { queueOnDevices } from "@/lib/jobs";

const ACTIONS = { "quick-scan": "defender-quick-scan", "full-scan": "defender-full-scan", "update-definitions": "defender-update" } as const;

/** Microsoft Defender actions on many PCs at once. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("commands:execute");
  if (!rateLimit(`security:${user.id}`, 20, 60_000).ok) throw new HttpError(429, "Too many requests. Wait a moment.");
  const input = await parseJson(req, z.object({ action: z.enum(["quick-scan", "full-scan", "update-definitions"]), deviceIds: z.array(z.string().max(40)).max(5000).default([]), all: z.boolean().default(false), confirm: z.boolean().optional() }).strict());
  if (input.confirm !== true) throw new HttpError(428, "This needs confirmation");
  const deviceIds = input.all ? (await prisma.device.findMany({ where: { credential: { revokedAt: null } }, select: { id: true } })).map((d) => d.id) : input.deviceIds;
  if (deviceIds.length === 0) throw new HttpError(422, "Choose at least one PC");
  const r = await queueOnDevices({ templateKey: ACTIONS[input.action], deviceIds, requestedById: user.id });
  await audit({ actor: user, action: `security.${input.action}`, success: true, ipAddress: await clientIp(), details: { devices: r.queued } });
  return NextResponse.json({ queued: r.queued, skipped: r.skipped });
});

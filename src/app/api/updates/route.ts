import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { queueOnDevices } from "@/lib/jobs";

const body = z
  .object({
    action: z.enum(["scan", "install"]),
    /** Specific devices, or every device with an agent when `all` is true. */
    deviceIds: z.array(z.string().max(40)).max(5000).default([]),
    all: z.boolean().default(false),
    scope: z.enum(["Security", "SecurityAndCritical", "All"]).default("Security"),
    restart: z.enum(["Never", "IfNeeded"]).default("Never"),
    kb: z.string().regex(/^KB\d{6,8}$/).optional(),
    confirm: z.boolean().optional(),
  })
  .strict();

/** Check for or install Windows updates on many PCs at once. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("commands:execute");
  if (!rateLimit(`updates:${user.id}`, 20, 60_000).ok) throw new HttpError(429, "Too many requests. Wait a moment.");
  const input = await parseJson(req, body);
  if (input.action === "install" && input.confirm !== true) throw new HttpError(428, "Installing updates needs confirmation");
  const deviceIds = input.all
    ? (await prisma.device.findMany({ where: { credential: { revokedAt: null } }, select: { id: true } })).map((d) => d.id)
    : input.deviceIds;
  if (deviceIds.length === 0) throw new HttpError(422, "Choose at least one device");
  const r = await queueOnDevices({
    templateKey: input.action === "scan" ? "scan-windows-updates" : "install-windows-updates",
    parameters: input.action === "install" ? { Scope: input.scope, Restart: input.restart, ...(input.kb ? { KB: input.kb } : {}) } : {},
    deviceIds,
    requestedById: user.id,
  });
  await audit({
    actor: user,
    action: input.action === "scan" ? "updates.scan" : "updates.install",
    success: true,
    ipAddress: await clientIp(),
    details: { devices: r.queued, skipped: r.skipped.length, ...(input.action === "install" ? { scope: input.scope, restart: input.restart, kb: input.kb } : {}) },
  });
  return NextResponse.json({ queued: r.queued, skipped: r.skipped });
});

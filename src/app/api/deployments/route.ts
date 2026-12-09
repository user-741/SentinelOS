import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { can } from "@/lib/auth/rbac";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { queueOnDevices } from "@/lib/jobs";
import { commandFor } from "@/lib/software-packages";

const body = z
  .object({
    packageId: z.string().max(40),
    action: z.enum(["INSTALL", "UNINSTALL"]),
    deviceIds: z.array(z.string().max(40)).max(5000).default([]),
    groupId: z.string().max(40).optional(),
    all: z.boolean().default(false),
    confirm: z.boolean().optional(),
  })
  .strict();

/** Installs or removes a library app on many PCs. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("software:deploy");
  if (!rateLimit(`deploy:${user.id}`, 20, 60_000).ok) throw new HttpError(429, "Too many requests. Wait a moment.");
  const input = await parseJson(req, body);
  if (input.confirm !== true) throw new HttpError(428, "Deploying software needs confirmation");
  if (input.action === "UNINSTALL" && !can(user.role, "commands:destructive")) throw new HttpError(403, "Only administrators can remove software");
  const pkg = await prisma.softwarePackage.findUnique({ where: { id: input.packageId } });
  if (!pkg) throw new HttpError(404, "Package not found");
  const cmd = commandFor(pkg, input.action);
  if ("error" in cmd) throw new HttpError(422, cmd.error);

  const where = input.all ? {} : input.groupId ? { groupId: input.groupId } : { id: { in: input.deviceIds } };
  const deviceIds = (await prisma.device.findMany({ where: { ...where, credential: { revokedAt: null } }, select: { id: true } })).map((d) => d.id);
  if (deviceIds.length === 0) throw new HttpError(422, "No PCs with an agent match that choice");

  const deployment = await prisma.deployment.create({ data: { packageId: pkg.id, action: input.action, createdById: user.id } });
  const r = await queueOnDevices({ ...cmd, deviceIds, requestedById: user.id, deploymentId: deployment.id });
  await audit({
    actor: user,
    action: input.action === "INSTALL" ? "software.deploy" : "software.remove",
    targetType: "Deployment",
    targetId: deployment.id,
    success: true,
    ipAddress: await clientIp(),
    details: { package: pkg.name, devices: r.queued, groupId: input.groupId, all: input.all },
  });
  return NextResponse.json({ deploymentId: deployment.id, queued: r.queued, skipped: r.skipped }, { status: 201 });
});

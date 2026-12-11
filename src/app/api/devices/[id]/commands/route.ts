import { NextResponse } from "next/server";
import { INTERNAL_TEMPLATES } from "@/lib/jobs";
import { signalDevices } from "@/lib/job-signal";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { idSchema } from "@/lib/validation";
import { validateParams, type ParamSpec } from "@/lib/command-params";
import { rateLimit } from "@/lib/rate-limit";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handler(async (_req: Request, ctx: Ctx) => {
  await requirePermission("commands:view");
  const deviceId = idSchema.parse((await ctx.params).id);
  const dev = await prisma.device.findUnique({ where: { id: deviceId }, select: { platform: true, osName: true } });
  const platform = dev?.platform ?? "windows";
  // Windows Home can't accept Remote Desktop, so don't offer to turn it on or off there.
  const hidden = [...INTERNAL_TEMPLATES, ...(/\bHome\b/i.test(dev?.osName ?? "") ? ["enable-remote-desktop", "disable-remote-desktop"] : [])];
  const [templates, history] = await Promise.all([
    prisma.commandTemplate.findMany({ where: { isEnabled: true, platforms: { has: platform }, key: { notIn: hidden } }, orderBy: [{ risk: "asc" }, { name: "asc" }], select: { key: true, name: true, description: true, parameters: true, risk: true, requiresConfirmation: true } }),
    prisma.commandExecution.findMany({
      where: { deviceId },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { id: true, status: true, exitCode: true, createdAt: true, completedAt: true, parameters: true, template: { select: { name: true, key: true } }, requestedBy: { select: { name: true } } },
    }),
  ]);
  return NextResponse.json({ templates, history });
});

const body = z.object({ templateKey: z.string().max(60), parameters: z.record(z.string(), z.unknown()).default({}), confirm: z.boolean().optional() }).strict();

/** Queues an allowlisted command for the device. Free-form scripts are never accepted. */
export const POST = handler(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const user = await requirePermission("commands:execute");
  const deviceId = idSchema.parse((await ctx.params).id);
  if (!rateLimit(`cmd:${user.id}`, 30, 60_000).ok) throw new HttpError(429, "Too many commands. Wait a moment.");
  const input = await parseJson(req, body);
  const [device, template] = await Promise.all([
    prisma.device.findUnique({ where: { id: deviceId }, select: { id: true, hostname: true, platform: true, credential: { select: { revokedAt: true } } } }),
    prisma.commandTemplate.findUnique({ where: { key: input.templateKey } }),
  ]);
  if (!device) throw new HttpError(404, "Device not found");
  if (!device.credential || device.credential.revokedAt) throw new HttpError(409, "This device has no active agent");
  if (!template || !template.isEnabled || INTERNAL_TEMPLATES.includes(template.key)) throw new HttpError(422, "That command is not on the approved list");
  if (!(template.platforms?.length ? template.platforms : ["windows"]).includes(device.platform)) throw new HttpError(422, `"${template.name}" doesn't run on ${device.platform === "macos" ? "a Mac" : device.platform === "linux" ? "Linux" : "Windows"}`);
  if (template.risk === "DESTRUCTIVE" && !can(user.role, "commands:destructive")) throw new HttpError(403, "Only administrators can run this command");
  if (template.requiresConfirmation && input.confirm !== true) throw new HttpError(428, "This command needs confirmation");
  const checked = validateParams(template.parameters as ParamSpec[], input.parameters);
  if (!checked.ok) throw new HttpError(422, checked.error);

  const job = await prisma.commandExecution.create({ data: { templateId: template.id, deviceId, requestedById: user.id, parameters: checked.values } });
  signalDevices([deviceId]);
  await audit({
    actor: user,
    action: "command.queue",
    targetType: "CommandExecution",
    targetId: job.id,
    deviceId,
    success: true,
    ipAddress: await clientIp(),
    details: { hostname: device.hostname, template: template.key, risk: template.risk, parameters: checked.values },
  });
  return NextResponse.json({ id: job.id }, { status: 201 });
});

import { NextResponse } from "next/server";
import { cleanPowerShellErrors } from "@/lib/clean-errors";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handler(async (_req: Request, ctx: Ctx) => {
  await requirePermission("commands:view");
  const id = idSchema.parse((await ctx.params).id);
  const job = await prisma.commandExecution.findUnique({ where: { id }, include: { template: { select: { name: true, key: true } }, requestedBy: { select: { name: true } } } });
  if (!job) throw new HttpError(404, "Not found");
  return NextResponse.json({ job: job && job.stderr ? { ...job, stderr: cleanPowerShellErrors(job.stderr) } : job });
});

/** Cancels a command that the device has not picked up yet. */
export const DELETE = handler(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const user = await requirePermission("commands:execute");
  const id = idSchema.parse((await ctx.params).id);
  const res = await prisma.commandExecution.updateMany({ where: { id, status: "QUEUED" }, data: { status: "CANCELLED", completedAt: new Date() } });
  if (res.count === 0) throw new HttpError(409, "The device has already started this command");
  const job = await prisma.commandExecution.findUnique({ where: { id }, select: { deviceId: true } });
  await audit({ actor: user, action: "command.cancel", targetType: "CommandExecution", targetId: id, deviceId: job?.deviceId, success: true, ipAddress: await clientIp() });
  return NextResponse.json({ ok: true });
});

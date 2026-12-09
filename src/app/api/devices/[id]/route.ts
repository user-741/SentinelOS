import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { deviceDeleteSchema, deviceUpdateSchema, idSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const user = await requirePermission("devices:update");
  const id = idSchema.parse((await ctx.params).id);
  const input = await parseJson(req, deviceUpdateSchema);
  const ip = await clientIp();

  if (input.maintenanceMode !== undefined && !can(user.role, "devices:maintenance")) throw new HttpError(403, "You cannot change maintenance mode");

  const before = await prisma.device.findUnique({ where: { id }, select: { id: true, hostname: true, ownerId: true, groupId: true, tags: true, maintenanceMode: true } });
  if (!before) throw new HttpError(404, "Device not found");

  if (input.ownerId) {
    const emp = await prisma.employee.findUnique({ where: { id: input.ownerId } });
    if (!emp || !emp.isActive) throw new HttpError(422, "Employee not found or inactive");
  }
  if (input.groupId && !(await prisma.deviceGroup.findUnique({ where: { id: input.groupId } }))) throw new HttpError(422, "Group not found");

  const data = { ...input, tags: input.tags ? [...new Set(input.tags)] : undefined };
  try {
    const after = await prisma.device.update({ where: { id }, data, select: { ownerId: true, groupId: true, tags: true, maintenanceMode: true } });
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const k of Object.keys(input) as (keyof typeof after)[]) changes[k] = { from: before[k], to: after[k] };
    const action =
      input.maintenanceMode !== undefined ? (input.maintenanceMode ? "device.maintenance.enable" : "device.maintenance.disable") : input.ownerId !== undefined ? "device.assign" : "device.update";
    await audit({ actor: user, action, targetType: "Device", targetId: id, deviceId: id, success: true, ipAddress: ip, details: { hostname: before.hostname, changes } as never });
    return NextResponse.json({ ok: true, device: after });
  } catch (err) {
    await audit({ actor: user, action: "device.update", targetType: "Device", targetId: id, deviceId: id, success: false, ipAddress: ip, details: { error: String(err) } });
    throw err;
  }
});

/** Decommission: removes the device and all its telemetry. Requires typing the hostname to confirm. */
export const DELETE = handler(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const user = await requirePermission("devices:delete");
  const id = idSchema.parse((await ctx.params).id);
  const { confirmHostname } = await parseJson(req, deviceDeleteSchema);
  const device = await prisma.device.findUnique({ where: { id }, select: { hostname: true, isSimulated: true } });
  if (!device) throw new HttpError(404, "Device not found");
  if (confirmHostname !== device.hostname) throw new HttpError(422, "Hostname confirmation does not match");
  await prisma.device.delete({ where: { id } });
  await audit({ actor: user, action: "device.decommission", targetType: "Device", targetId: id, success: true, ipAddress: await clientIp(), details: { hostname: device.hostname, simulated: device.isSimulated } });
  return NextResponse.json({ ok: true });
});

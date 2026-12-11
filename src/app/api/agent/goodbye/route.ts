import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { handler, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { authenticateAgent } from "@/lib/agent-ingest";
import { clientIp } from "@/lib/auth/session";

const body = z.object({ by: z.string().max(100).optional() }).strict();

/**
 * Sent by the agent just before it removes itself on the PC with the removal code. The PC stays
 * listed (with its history) in maintenance mode, so it doesn't raise "stopped checking in" alerts.
 */
export const POST = handler(async (req: Request) => {
  const device = await authenticateAgent(req);
  const { by } = await parseJson(req, body);
  const health = (device.agentHealth ?? {}) as Record<string, unknown>;
  await prisma.device.update({
    where: { id: device.id },
    data: { maintenanceMode: true, agentHealth: { ...health, removedAt: new Date().toISOString(), removedBy: by ?? null } as never },
  });
  await prisma.alert.updateMany({ where: { deviceId: device.id, type: "DEVICE_OFFLINE", status: { not: "RESOLVED" } }, data: { status: "RESOLVED", resolvedAt: new Date() } });
  await audit({ actorEmail: "agent", action: "agent.removed-on-pc", targetType: "Device", targetId: device.id, deviceId: device.id, success: true, ipAddress: await clientIp(), details: { hostname: device.hostname, by: by ?? null } });
  return NextResponse.json({ ok: true });
});

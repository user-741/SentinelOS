import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { enrollSchema } from "@/lib/agent-schema";
import { deviceFieldsFromFacts, issueCredential } from "@/lib/agent-ingest";
import { clientIp } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";

/** Exchanges a single-use enrollment token for a per-device credential. */
export const POST = handler(async (req: Request) => {
  const ip = (await clientIp()) ?? "unknown";
  if (!rateLimit(`enroll:${ip}`, 300, 15 * 60_000).ok) throw new HttpError(429, "Too many enrollment attempts");
  const body = await parseJson(req, enrollSchema);
  const tokenHash = createHash("sha256").update(body.token).digest("hex");

  const result = await prisma.$transaction(async (tx) => {
    const token = await tx.enrollmentToken.findUnique({ where: { tokenHash } });
    if (!token || token.revokedAt) return { error: "This enrollment code is not valid. Create a new one with Add device." };
    if (token.expiresAt < new Date()) return { error: "This enrollment code has expired. Create a new one with Add device." };
    // Atomic single-use check.
    const claimed = await tx.enrollmentToken.updateMany({ where: { id: token.id, useCount: { lt: token.maxUses } }, data: { useCount: { increment: 1 } } });
    if (claimed.count === 0) return { error: "This enrollment code has already been used. Create a new one with Add device." };

    const fields = deviceFieldsFromFacts(body.facts);
    const existing = await tx.device.findUnique({ where: { agentDeviceId: body.agentId } });
    const device = existing
      ? await tx.device.update({ where: { id: existing.id }, data: { ...fields, agentVersion: body.agentVersion, lastSeenAt: new Date() } })
      : await tx.device.create({ data: { ...fields, agentDeviceId: body.agentId, agentVersion: body.agentVersion, lastSeenAt: new Date(), status: "ONLINE" } });
    const { credential, secretHash } = issueCredential(device.id);
    await tx.deviceCredential.upsert({
      where: { deviceId: device.id },
      update: { secretHash, rotatedAt: new Date(), revokedAt: null },
      create: { deviceId: device.id, secretHash },
    });
    await tx.enrollmentToken.update({ where: { id: token.id }, data: { enrolledDeviceId: device.id } });
    return { device, credential, tokenLabel: token.label, reenrolled: !!existing };
  });

  if ("error" in result) {
    await audit({ actorEmail: "agent", action: "device.enroll", success: false, ipAddress: ip, details: { hostname: body.facts.hostname, reason: result.error } });
    throw new HttpError(403, result.error!);
  }
  await audit({
    actorEmail: "agent",
    action: result.reenrolled ? "device.reenroll" : "device.enroll",
    targetType: "Device",
    targetId: result.device.id,
    deviceId: result.device.id,
    success: true,
    ipAddress: ip,
    details: { hostname: result.device.hostname, token: result.tokenLabel },
  });
  return NextResponse.json({ deviceId: result.device.id, credential: result.credential, heartbeatIntervalSec: result.device.heartbeatIntervalSec }, { status: 201 });
});

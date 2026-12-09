import "server-only";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";

export type AuditEntry = {
  actor?: { id: string; email: string } | null;
  actorEmail?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  deviceId?: string | null;
  success: boolean;
  ipAddress?: string | null;
  details?: Prisma.InputJsonValue;
};

/**
 * Appends an audit record. Audit writes must never be silently skipped for
 * privileged actions, so failures are logged loudly and rethrown.
 */
export async function audit(entry: AuditEntry) {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: entry.actor?.id ?? null,
        actorEmail: entry.actor?.email ?? entry.actorEmail ?? null,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        deviceId: entry.deviceId ?? null,
        success: entry.success,
        ipAddress: entry.ipAddress ?? null,
        details: entry.details,
      },
    });
  } catch (err) {
    console.error(JSON.stringify({ level: "error", msg: "audit write failed", action: entry.action, err: String(err) }));
    throw err;
  }
}

import { handler } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { csvResponse, toCsv } from "@/lib/csv";

export const GET = handler(async (req: Request) => {
  const user = await requirePermission("audit:view");
  const days = Math.min(3650, Math.max(1, Number(new URL(req.url).searchParams.get("days")) || 90));
  const logs = await prisma.auditLog.findMany({ where: { occurredAt: { gte: new Date(Date.now() - days * 86_400_000) } }, orderBy: { occurredAt: "desc" }, include: { device: { select: { hostname: true } } }, take: 500_000 });
  await audit({ actor: user, action: "export.audit", success: true, details: { rows: logs.length, days } });
  return csvResponse("audit-log", toCsv(["Time (UTC)", "Actor", "Action", "Target type", "Target ID", "Device", "Result", "Source IP", "Details"], logs.map((l) => [l.occurredAt, l.actorEmail, l.action, l.targetType, l.targetId, l.device?.hostname, l.success ? "success" : "failed", l.ipAddress, l.details ? JSON.stringify(l.details) : ""])));
});

import { handler } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { csvStreamResponse, pagesById } from "@/lib/csv";

const PAGE = 5000;

export const GET = handler(async (req: Request) => {
  const user = await requirePermission("audit:view");
  const days = Math.min(3650, Math.max(1, Number(new URL(req.url).searchParams.get("days")) || 90));
  const where = { occurredAt: { gte: new Date(Date.now() - days * 86_400_000) } };
  const total = await prisma.auditLog.count({ where });
  await audit({ actor: user, action: "export.audit", success: true, details: { rows: total, days } });
  return csvStreamResponse(
    "audit-log",
    ["Time (UTC)", "Actor", "Action", "Target type", "Target ID", "Device", "Result", "Source IP", "Details"],
    pagesById(
      (after?: bigint) => prisma.auditLog.findMany({ where, orderBy: { id: "desc" }, take: PAGE, ...(after !== undefined ? { cursor: { id: after }, skip: 1 } : {}), include: { device: { select: { hostname: true } } } }),
      (l) => [l.occurredAt, l.actorEmail, l.action, l.targetType, l.targetId, l.device?.hostname, l.success ? "success" : "failed", l.ipAddress, l.details ? JSON.stringify(l.details) : ""],
    ),
  );
});

import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { handler } from "@/lib/api";
import { requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";

const params = z.object({
  status: z.enum(["active", "resolved", "all"]).default("active"),
  deviceId: idSchema.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

/** JSON list of alerts, newest first. */
export const GET = handler(async (req: Request) => {
  await requirePermission("alerts:view");
  const p = params.parse(Object.fromEntries(new URL(req.url).searchParams));
  const alerts = await prisma.alert.findMany({
    where: { ...(p.deviceId ? { deviceId: p.deviceId } : {}), ...(p.status === "active" ? { status: { not: "RESOLVED" } } : p.status === "resolved" ? { status: "RESOLVED" } : {}) },
    orderBy: { detectedAt: "desc" },
    take: p.limit,
    select: { id: true, type: true, severity: true, status: true, title: true, description: true, recommendation: true, detectedAt: true, lastSeenAt: true, resolvedAt: true, occurrences: true, deviceId: true, assigneeId: true, ticketId: true },
  });
  return NextResponse.json({ alerts });
});

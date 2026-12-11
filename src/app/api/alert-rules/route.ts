import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { clearAlertRuleCache } from "@/lib/alerts";

const LIMITS: Record<string, [number, number]> = {
  HIGH_CPU: [50, 100],
  HIGH_MEMORY: [50, 100],
  LOW_DISK: [1, 50],
  DEVICE_OFFLINE: [2, 60],
  SERVICE_STOPPED: [1, 1],
  DEFENDER_THREAT: [1, 1],
  SECURITY_OFF: [1, 1],
  AGENT_PROBLEM: [1, 1],
  REMOTE_TOOL: [1, 1],
};

const body = z
  .object({
    rules: z.array(
      z.object({
        type: z.enum(["HIGH_CPU", "HIGH_MEMORY", "LOW_DISK", "DEVICE_OFFLINE", "SERVICE_STOPPED", "DEFENDER_THREAT", "SECURITY_OFF", "AGENT_PROBLEM", "REMOTE_TOOL", "TAMPER"]),
        enabled: z.boolean(),
        threshold: z.coerce.number(),
        durationSec: z.coerce.number().int().min(0).max(3600),
        severity: z.enum(["INFO", "WARNING", "CRITICAL"]),
      })
    ),
  })
  .strict()
  .superRefine((v, ctx) => {
    for (const [i, r] of v.rules.entries()) {
      const [lo, hi] = LIMITS[r.type];
      if (r.threshold < lo || r.threshold > hi) ctx.addIssue({ code: "custom", path: ["rules", i, "threshold"], message: `${r.type} threshold must be between ${lo} and ${hi}` });
    }
  });

export const PATCH = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("alerts:configure");
  const { rules } = await parseJson(req, body);
  for (const r of rules) await prisma.alertRule.upsert({ where: { type: r.type }, update: r, create: r });
  clearAlertRuleCache();
  await audit({ actor: user, action: "alert.rules.update", targetType: "AlertRule", success: true, ipAddress: await clientIp(), details: { rules } });
  return NextResponse.json({ ok: true });
});

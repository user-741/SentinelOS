import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handler, HttpError } from "@/lib/api";
import { apiCaller } from "@/lib/api-token";
import { effectiveStatus } from "@/lib/device-status";
import { postureChecks, postureSummary, type PostureReport } from "@/lib/posture";
import { idSchema } from "@/lib/validation";

/** One device in full: facts, security checks and report, agent health, latest metrics, open alerts. */
export const GET = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await apiCaller(req, "devices:view");
  const id = idSchema.parse((await ctx.params).id);
  const d = await prisma.device.findUnique({
    where: { id },
    include: {
      group: { select: { name: true } },
      owner: { select: { id: true, name: true, email: true } },
      metrics: { orderBy: { collectedAt: "desc" }, take: 1 },
      alerts: { where: { status: { not: "RESOLVED" } }, select: { id: true, type: true, severity: true, title: true, detectedAt: true } },
    },
  });
  if (!d) throw new HttpError(404, "Device not found");
  const posture = d.posture as PostureReport | null;
  const m = d.metrics[0];
  return NextResponse.json(
    {
      data: {
        id: d.id,
        hostname: d.hostname,
        status: effectiveStatus({ ...d, latest: null }),
        os: { name: d.osName, version: d.osVersion, build: d.osBuild },
        hardware: { manufacturer: d.manufacturer, model: d.model, serialNumber: d.serialNumber, cpu: d.cpuModel, cores: d.cpuCores, ramBytes: d.totalRamBytes === null ? null : Number(d.totalRamBytes), diskBytes: d.totalDiskBytes === null ? null : Number(d.totalDiskBytes) },
        network: { ipAddress: d.ipAddress, macAddress: d.macAddress },
        agentVersion: d.agentVersion,
        lastSeenAt: d.lastSeenAt,
        group: d.group?.name ?? null,
        employee: d.owner,
        security: { summary: postureSummary(posture), checks: postureChecks(posture), report: posture, reportedAt: d.postureAt },
        agentHealth: d.agentHealth,
        latestMetrics: m ? { at: m.collectedAt, cpuPercent: m.cpuPercent, memoryPercent: m.memoryPercent, diskPercent: m.diskPercent } : null,
        openAlerts: d.alerts,
      },
    },
    { headers: { "cache-control": "no-store" } },
  );
});

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handler, HttpError, parseJson } from "@/lib/api";
import { checkinSchema } from "@/lib/agent-schema";
import { authenticateAgent, recordCheckin } from "@/lib/agent-ingest";
import { rateLimit } from "@/lib/rate-limit";
import { AGENT_VERSION } from "@/lib/agent-config";

/** Periodic agent check-in: facts, metrics, optional inventory and security posture. */
export const POST = handler(async (req: Request) => {
  const device = await authenticateAgent(req);
  if (!rateLimit(`checkin:${device.id}`, 30, 60_000).ok) throw new HttpError(429, "Checking in too often");
  const body = await parseJson(req, checkinSchema);
  await recordCheckin(device, body.agentVersion, body.facts, body.metrics, body.inventory, body.posture, body.agentHealth as never);
  const pendingJobs = await prisma.commandExecution.count({ where: { deviceId: device.id, status: "QUEUED" } });
  return NextResponse.json({
    heartbeatIntervalSec: device.heartbeatIntervalSec,
    maintenanceMode: device.maintenanceMode,
    pendingJobs,
    latestAgentVersion: AGENT_VERSION,
    // Ask for a full inventory every hour (it feeds the change timeline), or immediately if we have none yet.
    inventoryWanted:
      !body.inventory &&
      (!device.postureAt ||
      Date.now() - device.postureAt.getTime() > 3_600_000 ||
      (!!device.inventoryRequestedAt && device.inventoryRequestedAt > device.postureAt)),
  });
});

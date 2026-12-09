import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handler, HttpError } from "@/lib/api";
import { authenticateAgent } from "@/lib/agent-ingest";
import { rateLimit } from "@/lib/rate-limit";

/** The agent collects queued commands. Each job is handed out once (QUEUED -> DISPATCHED). */
export const POST = handler(async (req: Request) => {
  const device = await authenticateAgent(req);
  if (!rateLimit(`jobs:${device.id}`, 40, 60_000).ok) throw new HttpError(429, "Polling too often");
  const queued = await prisma.commandExecution.findMany({
    where: { deviceId: device.id, status: "QUEUED" },
    orderBy: { createdAt: "asc" },
    take: 5,
    include: { template: true },
  });
  const jobs = [];
  for (const j of queued) {
    const claimed = await prisma.commandExecution.updateMany({ where: { id: j.id, status: "QUEUED" }, data: { status: "DISPATCHED", dispatchedAt: new Date() } });
    if (claimed.count === 0) continue;
    jobs.push({ id: j.id, name: j.template.name, script: j.template.script, parameters: j.parameters, parameterSpec: j.template.parameters, timeoutSec: j.template.timeoutSec });
  }
  return NextResponse.json({ jobs });
});

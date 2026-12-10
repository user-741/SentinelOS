import { prisma } from "@/lib/db";
import { handler, HttpError } from "@/lib/api";
import { authenticateAgent } from "@/lib/agent-ingest";
import { rateLimit } from "@/lib/rate-limit";
import { shellJobLines } from "@/lib/shell-jobs";

/** The Mac and Linux agent collects queued commands, in the line format from lib/shell-jobs. */
export const POST = handler(async (req: Request) => {
  const device = await authenticateAgent(req);
  if (device.platform === "windows") throw new HttpError(409, "Windows agents use /api/agent/jobs");
  if (!rateLimit(`jobs:${device.id}`, 40, 60_000).ok) throw new HttpError(429, "Polling too often");
  const queued = await prisma.commandExecution.findMany({ where: { deviceId: device.id, status: "QUEUED" }, orderBy: { createdAt: "asc" }, take: 5, include: { template: true } });
  const jobs = [];
  for (const j of queued) {
    // Belt and braces: never hand a Windows-only script to a Mac or Linux computer.
    if (!j.template.platforms.includes(device.platform)) {
      await prisma.commandExecution.updateMany({ where: { id: j.id, status: "QUEUED" }, data: { status: "FAILED", stderr: `This script doesn't run on ${device.platform}.`, completedAt: new Date() } });
      continue;
    }
    const claimed = await prisma.commandExecution.updateMany({ where: { id: j.id, status: "QUEUED" }, data: { status: "DISPATCHED", dispatchedAt: new Date() } });
    if (claimed.count) jobs.push({ id: j.id, script: j.template.script, timeoutSec: j.template.timeoutSec, parameters: j.parameters });
  }
  return new Response(shellJobLines(jobs), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
});

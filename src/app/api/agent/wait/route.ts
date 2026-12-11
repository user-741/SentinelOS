import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { handler, parseJson } from "@/lib/api";
import { authenticateAgent } from "@/lib/agent-ingest";
import { nextSignal } from "@/lib/job-signal";

const body = z.object({ seconds: z.number().int().min(1).max(60).optional() }).strict();
const MAX_WAIT_MS = 25_000;

/**
 * Long poll: the agent waits here between check-ins and is answered as soon as a command is queued
 * for its PC (or after up to 25 seconds), so commands start within seconds.
 */
export const POST = handler(async (req: Request) => {
  const device = await authenticateAgent(req);
  const { seconds } = await parseJson(req, body);
  const until = Date.now() + Math.min(MAX_WAIT_MS, (seconds ?? 25) * 1000);
  const pending = () => prisma.commandExecution.count({ where: { deviceId: device.id, status: "QUEUED" } });
  let count = await pending();
  while (!count && Date.now() < until && !req.signal.aborted) {
    await nextSignal(device.id, Math.min(3000, until - Date.now()));
    count = await pending();
  }
  await prisma.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
  return NextResponse.json({ pendingJobs: count });
});

import { NextResponse } from "next/server";
import { cleanPowerShellErrors } from "@/lib/clean-errors";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { authenticateAgent } from "@/lib/agent-ingest";
import { idSchema } from "@/lib/validation";
import { onJobFinished } from "@/lib/jobs";
import { redactRemoteControl } from "@/lib/remote-control";

const MAX = 256 * 1024;
const body = z.object({
  status: z.enum(["RUNNING", "SUCCEEDED", "FAILED", "TIMED_OUT"]),
  exitCode: z.coerce.number().int().optional(),
  stdout: z.string().max(MAX * 2).optional(),
  stderr: z.string().max(MAX * 2).optional(),
});

/** The agent reports a command's progress or result. */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const device = await authenticateAgent(req);
  const id = idSchema.parse((await ctx.params).id);
  const input = await parseJson(req, body);
  const job = await prisma.commandExecution.findUnique({ where: { id }, include: { template: true, requestedBy: true } });
  if (!job || job.deviceId !== device.id) throw new HttpError(404, "Job not found");
  if (["SUCCEEDED", "FAILED", "TIMED_OUT", "CANCELLED"].includes(job.status)) return NextResponse.json({ ok: true, ignored: true });
  const done = input.status !== "RUNNING";
  await prisma.commandExecution.update({
    where: { id },
    data: {
      status: input.status,
      exitCode: input.exitCode ?? null,
      // The remote-control password is stored only encrypted (onJobFinished), never in the output.
      stdout: input.stdout ? (job.template.key === "setup-remote-control" ? redactRemoteControl(input.stdout) : input.stdout).slice(0, MAX) : null,
      stderr: input.stderr ? cleanPowerShellErrors(input.stderr).slice(0, MAX) : null,
      completedAt: done ? new Date() : null,
    },
  });
  if (done) await onJobFinished({ ...job, status: input.status, stdout: input.stdout ?? null }).catch((e) => console.error(JSON.stringify({ level: "error", msg: "job hook failed", err: String(e) })));
  if (done)
    await audit({
      actor: job.requestedBy,
      action: "command.result",
      targetType: "CommandExecution",
      targetId: id,
      deviceId: device.id,
      success: input.status === "SUCCEEDED",
      details: { template: job.template.key, status: input.status, exitCode: input.exitCode ?? null },
    });
  return NextResponse.json({ ok: true });
});

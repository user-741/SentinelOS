import "server-only";
import { changesTextForAlert } from "@/lib/queries/changes";
import { prisma } from "@/lib/db";
import { queueOnDevices } from "@/lib/jobs";
import { nextRun, scheduleOf } from "@/lib/schedule";
import { createTicket } from "@/lib/tickets";
import { resolveParameters, type Step } from "@/lib/automation-rules";

type Workflow = Awaited<ReturnType<typeof prisma.automationWorkflow.findFirstOrThrow>>;

/** Devices (with an active agent) a workflow applies to. */
export async function targetDeviceIds(w: Pick<Workflow, "targetKind" | "targetGroupId" | "targetTag" | "targetDeviceIds">, only?: string[]) {
  const base = { credential: { revokedAt: null }, ...(only ? { id: { in: only } } : {}) };
  const where =
    w.targetKind === "GROUP" && w.targetGroupId
      ? { ...base, groupId: w.targetGroupId }
      : w.targetKind === "TAG" && w.targetTag
        ? { ...base, tags: { has: w.targetTag } }
        : w.targetKind === "DEVICES"
          ? { ...base, id: { in: only ? w.targetDeviceIds.filter((x) => only.includes(x)) : w.targetDeviceIds } }
          : base;
  return (await prisma.device.findMany({ where, select: { id: true } })).map((d) => d.id);
}

/** Starts one run of a workflow on the given devices. */
export async function startRun(w: Workflow, trigger: "SCHEDULE" | "ALERT" | "MANUAL", deviceIds: string[], alert?: { id: string; dedupeKey: string }) {
  const step = (w.steps as Step[])[0];
  const run = await prisma.workflowRun.create({ data: { workflowId: w.id, trigger, alertId: alert?.id ?? null, status: "RUNNING" } });
  if (!step || deviceIds.length === 0) {
    await prisma.workflowRun.update({ where: { id: run.id }, data: { status: "SUCCEEDED", completedAt: new Date(), note: deviceIds.length === 0 ? "No PCs matched" : "No command set" } });
    return { runId: run.id, queued: 0 };
  }
  try {
    const parameters = resolveParameters(step.parameters ?? {}, alert);
    const r = await queueOnDevices({ templateKey: step.templateKey, parameters, deviceIds, requestedById: w.createdById, workflowRunId: run.id });
    await prisma.workflowRun.update({ where: { id: run.id }, data: { deviceCount: r.queued, ...(r.queued === 0 ? { status: "SUCCEEDED", completedAt: new Date(), note: "No PCs with an agent matched" } : {}) } });
    await prisma.automationWorkflow.update({ where: { id: w.id }, data: { lastRunAt: new Date() } });
    return { runId: run.id, queued: r.queued };
  } catch (e) {
    await prisma.workflowRun.update({ where: { id: run.id }, data: { status: "FAILED", completedAt: new Date(), note: e instanceof Error ? e.message.slice(0, 300) : "Could not start" } });
    return { runId: run.id, queued: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Opens a ticket for an alert a workflow responded to, so a person checks the result. */
async function ticketForAlert(w: Workflow, a: { id: string; deviceId: string; title: string; description: string; recommendation: string | null; severity: string; type: string; detectedAt: Date }) {
  const ticket = await createTicket({
      source: "AUTOMATION",
      quiet: true,
      title: a.title,
      description: `${a.description}\n\nSuggested fix: ${a.recommendation ?? "none given"}\n\n${await changesTextForAlert(a)}\n\nOpened by the automation "${w.name}", which also ran its command on this PC. Check the result on the PC's Commands tab.`,
      priority: a.severity === "CRITICAL" ? "HIGH" : "MEDIUM",
      deviceId: a.deviceId,
      createdById: w.createdById,
  });
  await prisma.alert.update({ where: { id: a.id }, data: { ticketId: ticket.id } });
}

/** Runs scheduled workflows that are due. Called every 30 seconds. */
export async function tickSchedules(now = new Date()) {
  const due = await prisma.automationWorkflow.findMany({ where: { isEnabled: true, trigger: "SCHEDULE", nextRunAt: { lte: now } } });
  for (const w of due) {
    const sched = scheduleOf(w);
    // Move the next run on first, so a slow or failing run can't fire twice.
    await prisma.automationWorkflow.update({ where: { id: w.id }, data: { nextRunAt: sched ? nextRun(sched, now) : null } });
    await startRun(w, "SCHEDULE", await targetDeviceIds(w));
  }
  return due.length;
}

/** Runs alert-triggered workflows for alerts that opened since the last check. Called every 30 seconds. */
export async function tickAlertTriggers(now = new Date()) {
  const flows = await prisma.automationWorkflow.findMany({ where: { isEnabled: true, trigger: "ALERT", alertType: { not: null } } });
  let started = 0;
  for (const w of flows) {
    const since = w.alertCursor ?? w.updatedAt;
    await prisma.automationWorkflow.update({ where: { id: w.id }, data: { alertCursor: now } });
    const alerts = await prisma.alert.findMany({
      where: { type: w.alertType!, detectedAt: { gt: since, lte: now }, status: { not: "RESOLVED" } },
      orderBy: { detectedAt: "asc" },
      take: 1000,
      select: { id: true, deviceId: true, dedupeKey: true, ticketId: true, title: true, description: true, recommendation: true, severity: true, type: true, detectedAt: true },
    });
    if (alerts.length === 0) continue;
    const eligible = new Set(await targetDeviceIds(w, [...new Set(alerts.map((a) => a.deviceId))]));
    // Cooldown: skip devices this workflow ran on recently.
    const recent = await prisma.commandExecution.findMany({
      where: { workflowRun: { workflowId: w.id }, deviceId: { in: [...eligible] }, createdAt: { gt: new Date(now.getTime() - w.cooldownMinutes * 60_000) } },
      select: { deviceId: true },
    });
    const cooling = new Set(recent.map((r) => r.deviceId));
    const done = new Set<string>();
    for (const a of alerts) {
      if (!eligible.has(a.deviceId) || cooling.has(a.deviceId) || done.has(a.deviceId)) continue;
      done.add(a.deviceId);
      if (w.createTicket && !a.ticketId) await ticketForAlert(w, a).catch(() => {});
      await startRun(w, "ALERT", [a.deviceId], a);
      started++;
    }
  }
  return started;
}

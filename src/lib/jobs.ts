import "server-only";
import { prisma } from "@/lib/db";
import { validateParams, type ParamSpec } from "@/lib/command-params";
import { HttpError } from "@/lib/api";

/** Commands allowed this long or longer run in the background on the PC, so it keeps checking in. */
export const BACKGROUND_SECONDS = 300;
/** A queued command the PC hasn't collected after this long is cancelled. */
export const QUEUED_EXPIRY_HOURS = 24;
/** Extra time after a command's own time limit before the console gives up waiting for a result. */
const RESULT_GRACE_MS = 15 * 60_000;

export const isBackground = (timeoutSec: number) => timeoutSec >= BACKGROUND_SECONDS;

type QueueOptions = {
  templateKey: string;
  parameters?: Record<string, unknown>;
  deviceIds: string[];
  requestedById: string;
  deploymentId?: string;
  workflowRunId?: string;
};

/**
 * Queues one approved command on many devices. Parameters are validated once against the
 * template. Devices without an active agent are skipped and returned in `skipped`.
 */
export async function queueOnDevices(o: QueueOptions) {
  const template = await prisma.commandTemplate.findUnique({ where: { key: o.templateKey } });
  if (!template || !template.isEnabled) throw new HttpError(422, "That command is not on the approved list");
  const checked = validateParams(template.parameters as ParamSpec[], o.parameters ?? {});
  if (!checked.ok) throw new HttpError(422, checked.error);
  const devices = await prisma.device.findMany({
    where: { id: { in: [...new Set(o.deviceIds)] } },
    select: { id: true, hostname: true, platform: true, credential: { select: { revokedAt: true } } },
  });
  // A script only runs on the platforms it was written for (PowerShell on Windows, shell on Linux and Mac).
  const platforms = template.platforms?.length ? template.platforms : ["windows"];
  const ok = devices.filter((d) => d.credential && !d.credential.revokedAt && platforms.includes(d.platform));
  const skipped = devices.filter((d) => !ok.includes(d)).map((d) => d.hostname);
  if (ok.length)
    await prisma.commandExecution.createMany({
      data: ok.map((d) => ({
        templateId: template.id,
        deviceId: d.id,
        requestedById: o.requestedById,
        parameters: checked.values,
        deploymentId: o.deploymentId ?? null,
        workflowRunId: o.workflowRunId ?? null,
      })),
    });
  return { template, queued: ok.length, skipped, parameters: checked.values };
}

/** Cancels commands nobody collected and gives up on ones whose result never arrived. */
export async function sweepJobs(now = new Date()) {
  const expired = await prisma.commandExecution.updateMany({
    where: { status: "QUEUED", createdAt: { lt: new Date(now.getTime() - QUEUED_EXPIRY_HOURS * 3_600_000) } },
    data: { status: "CANCELLED", completedAt: now, stderr: `Cancelled: the PC didn't check in within ${QUEUED_EXPIRY_HOURS} hours.` },
  });
  const running = await prisma.commandExecution.findMany({
    where: { status: { in: ["DISPATCHED", "RUNNING"] } },
    select: { id: true, dispatchedAt: true, createdAt: true, template: { select: { timeoutSec: true } } },
    take: 5000,
  });
  const stuck = running
    .filter((j) => now.getTime() - (j.dispatchedAt ?? j.createdAt).getTime() > j.template.timeoutSec * 1000 + RESULT_GRACE_MS)
    .map((j) => j.id);
  if (stuck.length)
    await prisma.commandExecution.updateMany({
      where: { id: { in: stuck }, status: { in: ["DISPATCHED", "RUNNING"] } },
      data: { status: "TIMED_OUT", completedAt: now, stderr: "No result arrived from the PC. It may have been switched off while the command ran." },
    });
  await finishWorkflowRuns();
  return { cancelled: expired.count, timedOut: stuck.length };
}

/** Marks automation runs complete once all their commands have finished. */
export async function finishWorkflowRuns() {
  const open = await prisma.workflowRun.findMany({ where: { completedAt: null }, select: { id: true, executions: { select: { status: true } } }, take: 500 });
  for (const r of open) {
    if (r.executions.some((e) => ["QUEUED", "DISPATCHED", "RUNNING"].includes(e.status))) continue;
    const failed = r.executions.some((e) => e.status !== "SUCCEEDED");
    await prisma.workflowRun.update({ where: { id: r.id }, data: { completedAt: new Date(), status: r.executions.length === 0 ? "SUCCEEDED" : failed ? "FAILED" : "SUCCEEDED" } });
  }
}

/** Templates that change what's installed: the next check-in should send a fresh inventory. */
const CHANGES_INVENTORY = new Set(["install-windows-updates", "install-winget-package", "uninstall-winget-package", "install-msi", "uninstall-msi", "enable-remote-desktop", "disable-remote-desktop", "defender-quick-scan", "defender-full-scan", "defender-update", "repair-agent", "uninstall-windows-update", "fix-windows-update", "fix-clock", "repair-system-files", "set-safe-dns", "app-block-set", "app-block-clear"]);

/** Runs after a command finishes: stores update scans, asks for a fresh inventory, queues a rescan. */
export async function onJobFinished(job: { id: string; deviceId: string; requestedById: string; status: string; stdout: string | null; template: { key: string } }) {
  const key = job.template.key;
  if (CHANGES_INVENTORY.has(key)) await prisma.device.update({ where: { id: job.deviceId }, data: { inventoryRequestedAt: new Date() } });
  if (job.status !== "SUCCEEDED") {
    await finishWorkflowRuns();
    return;
  }
  if (key === "setup-remote-control") {
    const { parseRemoteControl } = await import("@/lib/remote-control");
    const { encryptSecret } = await import("@/lib/auth/totp");
    const r = parseRemoteControl(job.stdout);
    if (r) await prisma.device.update({ where: { id: job.deviceId }, data: { rustdeskId: r.id, rustdeskPassword: encryptSecret(r.password), rustdeskVersion: r.version } });
  }
  if (key === "remove-remote-control") await prisma.device.update({ where: { id: job.deviceId }, data: { rustdeskId: null, rustdeskPassword: null, rustdeskVersion: null } });
  if (key === "scan-windows-updates") {
    const { parseUpdateScan, storeUpdateScan } = await import("@/lib/updates");
    const scan = parseUpdateScan(job.stdout);
    if (scan) await storeUpdateScan(job.deviceId, scan);
  }
  if (key === "install-windows-updates") {
    const { parseInstallResult } = await import("@/lib/updates");
    const r = parseInstallResult(job.stdout);
    const kbs = (r?.installed ?? []).map((u) => u.kb).filter((k): k is string => !!k);
    if (kbs.length) await prisma.deviceUpdate.deleteMany({ where: { deviceId: job.deviceId, kb: { in: kbs } } });
    // See what's left after installing.
    await queueOnDevices({ templateKey: "scan-windows-updates", deviceIds: [job.deviceId], requestedById: job.requestedById }).catch(() => {});
  }
  // Show isolation straight away; the agent's next check-in confirms it.
  if (key === "isolate-device") await prisma.device.update({ where: { id: job.deviceId }, data: { isolatedAt: new Date() } });
  if (key === "release-isolation") await prisma.device.update({ where: { id: job.deviceId }, data: { isolatedAt: null } });
  await finishWorkflowRuns();
}

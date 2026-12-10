/** Background jobs for the Node.js server runtime (loaded by instrumentation.ts). */
export async function startBackgroundJobs() {
  const { prisma } = await import("@/lib/db");
  const { sweepOfflineDevices } = await import("@/lib/alerts");
  const log = (msg: string, err?: unknown) => console.error(JSON.stringify({ level: "error", msg, err: String(err) }));

  const { sweepJobs } = await import("@/lib/jobs");
  setInterval(() => sweepOfflineDevices(prisma).catch((e) => log("offline sweep failed", e)), 60_000).unref();
  setInterval(() => sweepJobs().catch((e) => log("job sweep failed", e)), 60_000).unref();
  const { tickSchedules, tickAlertTriggers } = await import("@/lib/automation");
  const { tickNotifications } = await import("@/lib/notify");
  const { sweepSla } = await import("@/lib/tickets");
  const { pollMailbox } = await import("@/lib/mail-in");
  setInterval(() => pollMailbox().catch((e) => log("helpdesk mailbox failed", e)), 60_000).unref();
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await tickSchedules().catch((e) => log("automation schedule failed", e));
      await tickAlertTriggers().catch((e) => log("automation alert trigger failed", e));
      await tickNotifications().catch((e) => log("notifications failed", e));
      await sweepSla().catch((e) => log("SLA check failed", e));
    } finally {
      busy = false;
    }
  }, 30_000).unref();
  setInterval(async () => {
    try {
      const day = 86_400_000;
      await prisma.deviceMetric.deleteMany({ where: { collectedAt: { lt: new Date(Date.now() - 90 * day) } } });
      await prisma.deviceHeartbeat.deleteMany({ where: { receivedAt: { lt: new Date(Date.now() - 7 * day) } } });
      await prisma.deviceChange.deleteMany({ where: { detectedAt: { lt: new Date(Date.now() - 180 * day) } } });
      await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      await prisma.enrollmentToken.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 30 * day) } } });
      await prisma.inboundEmail.deleteMany({ where: { receivedAt: { lt: new Date(Date.now() - 90 * day) } } });
      await prisma.portalInvite.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 30 * day) } } });
    } catch (e) {
      log("retention cleanup failed", e);
    }
  }, 3_600_000).unref();
}

import "server-only";
import { prisma } from "@/lib/db";

const AD_ACTIONS = ["ad-unlock-account", "ad-enable-account", "ad-disable-account", "ad-require-password-change"];

/** PCs that reported the Active Directory PowerShell module (domain controllers, or PCs with RSAT). */
export async function directoryPcs() {
  const rows = await prisma.device.findMany({
    where: { credential: { revokedAt: null }, posture: { path: ["directory", "adTools"], equals: true } },
    orderBy: { hostname: "asc" },
    select: { id: true, hostname: true, posture: true },
  });
  return rows.map((r) => ({ id: r.id, hostname: r.hostname, domain: (r.posture as { directory?: { domain?: string } } | null)?.directory?.domain ?? null }));
}

const SELECT = { id: true, status: true, stdout: true, stderr: true, createdAt: true, completedAt: true, deviceId: true, parameters: true, device: { select: { hostname: true } }, template: { select: { key: true } } } as const;

/** Recent account checks (optionally for one user), each with the actions taken on that account since. */
export async function recentAccountChecks(username?: string, take = 15) {
  const where = { template: { key: "ad-check-account" }, ...(username ? { parameters: { path: ["Username"], equals: username } } : {}) };
  const checks = await prisma.commandExecution.findMany({ where, orderBy: { createdAt: "desc" }, take, select: SELECT });
  const users = [...new Set(checks.map((c) => String((c.parameters as { Username?: string } | null)?.Username ?? "")))];
  const actions = users.length
    ? await prisma.commandExecution.findMany({
        where: { template: { key: { in: AD_ACTIONS } }, OR: users.map((u) => ({ parameters: { path: ["Username"], equals: u } })) },
        orderBy: { createdAt: "asc" },
        take: 200,
        select: SELECT,
      })
    : [];
  return checks.map((c) => {
    const u = String((c.parameters as { Username?: string } | null)?.Username ?? "");
    return { check: c, followUps: actions.filter((a) => String((a.parameters as { Username?: string } | null)?.Username ?? "") === u && a.createdAt >= c.createdAt) };
  });
}

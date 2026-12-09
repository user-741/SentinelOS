import Link from "next/link";
import { redirect } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { enumLabel, formatDateTime, relativeTime } from "@/lib/format";
import { Badge, Card, CardHeader, CardTitle, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { UpdateActions } from "./update-actions";
import { AutoRefresh } from "@/components/auto-refresh";

export const metadata = { title: "Updates" };

const FILTERS = [
  ["all", "All PCs"],
  ["security", "Missing security updates"],
  ["any", "Missing any update"],
  ["never", "Never checked"],
  ["restart", "Waiting for a restart"],
] as const;

const PAGE = 100;

export default async function UpdatesPage({ searchParams }: { searchParams: Promise<{ filter?: string; q?: string; page?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "updates:view")) redirect("/");
  const sp = await searchParams;
  const filter = FILTERS.find(([k]) => k === sp.filter)?.[0] ?? "all";
  const q = (sp.q ?? "").trim().slice(0, 100).toLowerCase();
  const canRun = can(user.role, "commands:execute");

  const [devices, counts, security, topMissing, jobs] = await Promise.all([
    prisma.device.findMany({
      where: { credential: { revokedAt: null } },
      orderBy: { hostname: "asc" },
      select: { id: true, hostname: true, osName: true, osVersion: true, updatesScannedAt: true, posture: true, lastSeenAt: true },
    }),
    prisma.deviceUpdate.groupBy({ by: ["deviceId"], _count: true }),
    prisma.deviceUpdate.groupBy({ by: ["deviceId"], where: { isSecurity: true }, _count: true }),
    prisma.deviceUpdate.groupBy({ by: ["kb", "title"], where: { kb: { not: null } }, _count: true, orderBy: { _count: { kb: "desc" } }, take: 10 }),
    prisma.commandExecution.findMany({
      where: { template: { key: { in: ["scan-windows-updates", "install-windows-updates"] } } },
      orderBy: { createdAt: "desc" },
      take: 3000,
      select: { deviceId: true, status: true, createdAt: true, completedAt: true, template: { select: { key: true } } },
    }),
  ]);

  const total = new Map(counts.map((c) => [c.deviceId, c._count]));
  const sec = new Map(security.map((c) => [c.deviceId, c._count]));
  const latest = new Map<string, (typeof jobs)[number]>();
  const lastInstall = new Map<string, (typeof jobs)[number]>();
  for (const j of jobs) {
    if (!latest.has(j.deviceId)) latest.set(j.deviceId, j);
    if (j.template.key === "install-windows-updates" && !lastInstall.has(j.deviceId)) lastInstall.set(j.deviceId, j);
  }
  const restartNeeded = (p: unknown) => !!(p as { updates?: { rebootRequired?: boolean } } | null)?.updates?.rebootRequired;
  const rows = devices.map((d) => {
    const job = latest.get(d.id);
    const busy = job && ["QUEUED", "DISPATCHED", "RUNNING"].includes(job.status) ? (job.template.key === "scan-windows-updates" ? "Checking" : "Installing") : null;
    return { ...d, missing: total.get(d.id) ?? 0, missingSecurity: sec.get(d.id) ?? 0, busy, lastInstall: lastInstall.get(d.id), restart: restartNeeded(d.posture) };
  });
  const matching = rows.filter(
    (r) =>
      (!q || r.hostname.toLowerCase().includes(q)) &&
      (filter === "security" ? r.missingSecurity > 0 : filter === "any" ? r.missing > 0 : filter === "never" ? !r.updatesScannedAt : filter === "restart" ? r.restart : true),
  );
  const pages = Math.max(1, Math.ceil(matching.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  const shown = matching.slice((page - 1) * PAGE, page * PAGE);
  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const next = { filter: filter === "all" ? undefined : filter, q: q || undefined, page: undefined as string | undefined, ...patch };
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    return `/updates${p.size ? `?${p}` : ""}`;
  };
  const stats = {
    secPcs: rows.filter((r) => r.missingSecurity > 0).length,
    secTotal: rows.reduce((a, r) => a + r.missingSecurity, 0),
    never: rows.filter((r) => !r.updatesScannedAt).length,
    restart: rows.filter((r) => r.restart).length,
    upToDate: rows.filter((r) => r.updatesScannedAt && r.missing === 0).length,
  };

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        title="Windows updates"
        actions={rows.some((r) => r.busy) ? <AutoRefresh seconds={15} generatedAt={new Date().toISOString()} /> : undefined}
        description="See which PCs are missing updates, then install them. Checks and installs run in the background on each PC and can take a while; this page updates as results arrive."
      />
      <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Up to date" value={stats.upToDate} tone="ok" />
        <Stat label="Missing security updates" value={stats.secPcs} tone={stats.secPcs ? "crit" : undefined} sub={stats.secTotal ? `${stats.secTotal} updates in total` : undefined} />
        <Stat label="Waiting for a restart" value={stats.restart} tone={stats.restart ? "warn" : undefined} />
        <Stat label="Never checked" value={stats.never} />
        <Stat label="PCs with an agent" value={rows.length} />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap rounded-md border bg-surface p-0.5 text-sm">
        {FILTERS.map(([k, label]) => (
          <Link key={k} href={link({ filter: k === "all" ? undefined : k })} className={cn("rounded px-3 py-1.5", filter === k ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground")}>
            {label}
          </Link>
        ))}
      </div>
        <form>
          {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
          <input name="q" defaultValue={q} placeholder="Search PCs" aria-label="Search PCs" className="h-9 w-56 rounded-md border border-input bg-background px-3 text-sm placeholder:text-muted-foreground" />
        </form>
      </div>

      <div className="grid gap-3 xl:grid-cols-[1fr_340px]">
        <Card className="min-w-0">
          {rows.length === 0 ? (
            <EmptyState icon={<RefreshCw />} title="No PCs yet">
              Add a device first. Then check it for updates here.
            </EmptyState>
          ) : (
            <form id="updates-form">
              {canRun && <UpdateActions pageCount={shown.length} matchingIds={matching.map((r) => r.id)} />}
              <Table>
                <thead>
                  <tr>
                    {canRun && (
                      <Th className="w-8">
                        <span className="sr-only">Select</span>
                      </Th>
                    )}
                    <Th>Device</Th>
                    <Th>Security updates missing</Th>
                    <Th>All updates missing</Th>
                    <Th>Last checked</Th>
                    <Th>Last install</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id}>
                      {canRun && (
                        <Td>
                          <input type="checkbox" name="deviceId" value={r.id} aria-label={`Select ${r.hostname}`} className="size-4 accent-[hsl(var(--primary))]" />
                        </Td>
                      )}
                      <Td>
                        <Link href={`/devices/${r.id}?tab=security`} className="font-medium hover:text-primary">
                          {r.hostname}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          {r.osName} {r.osVersion}
                        </div>
                      </Td>
                      <Td>{!r.updatesScannedAt ? <span className="text-muted-foreground">-</span> : r.missingSecurity ? <Badge tone="crit">{r.missingSecurity}</Badge> : <Badge tone="ok">0</Badge>}</Td>
                      <Td className="tabular">{r.updatesScannedAt ? r.missing : "-"}</Td>
                      <Td className="text-muted-foreground" title={formatDateTime(r.updatesScannedAt)}>
                        {r.updatesScannedAt ? relativeTime(r.updatesScannedAt) : "Never"}
                      </Td>
                      <Td className="text-xs">
                        {r.lastInstall ? (
                          <>
                            <Badge tone={r.lastInstall.status === "SUCCEEDED" ? "ok" : ["QUEUED", "DISPATCHED", "RUNNING"].includes(r.lastInstall.status) ? "info" : "crit"}>
                              {r.lastInstall.status === "SUCCEEDED" ? "Done" : enumLabel(r.lastInstall.status)}
                            </Badge>{" "}
                            <span className="text-muted-foreground">{relativeTime(r.lastInstall.completedAt ?? r.lastInstall.createdAt)}</span>
                          </>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </Td>
                      <Td className="text-xs">
                        {r.busy ? <Badge tone="info">{r.busy}</Badge> : r.restart ? <Badge tone="warn">Restart needed</Badge> : null}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              {shown.length === 0 && <EmptyState title="No PCs match" />}
              {pages > 1 && (
                <div className="flex items-center justify-between border-t px-4 py-3 text-sm">
                  <span className="text-muted-foreground">
                    {(page - 1) * PAGE + 1} to {Math.min(page * PAGE, matching.length)} of {matching.length}
                  </span>
                  <div className="flex gap-2">
                    {page > 1 ? (
                      <Link href={link({ page: String(page - 1) })} className="rounded-md border px-3 py-1.5 hover:bg-accent">
                        Previous
                      </Link>
                    ) : null}
                    {page < pages ? (
                      <Link href={link({ page: String(page + 1) })} className="rounded-md border px-3 py-1.5 hover:bg-accent">
                        Next
                      </Link>
                    ) : null}
                  </div>
                </div>
              )}
            </form>
          )}
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Most-missed updates</CardTitle>
          </CardHeader>
          {topMissing.length === 0 ? (
            <EmptyState title="Nothing missing">Updates PCs are missing appear here after a check.</EmptyState>
          ) : (
            <ul className="divide-y">
              {topMissing.map((u) => (
                <li key={`${u.kb}-${u.title}`} className="px-4 py-2.5">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-mono text-xs">{u.kb}</span>
                    <span className="text-xs text-muted-foreground">{u._count} PCs</span>
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{u.title}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function Stat({ label, value, tone, sub }: { label: string; value: number; tone?: "ok" | "warn" | "crit"; sub?: string }) {
  return (
    <Card className="p-4">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className={cn("tabular mt-2 text-2xl font-semibold", tone === "ok" && "text-ok", tone === "warn" && "text-warn", tone === "crit" && "text-crit")}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </Card>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { Bell } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { formatDateTime, relativeTime, enumLabel } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { AlertActions } from "@/components/alert-actions";
import { ChangesBeforeAlert } from "@/components/change-list";
import { changesBeforeAlerts } from "@/lib/queries/changes";
import type { Prisma } from "@/generated/prisma/client";
import { cn } from "@/lib/utils";

export const metadata = { title: "Alerts" };

const VIEWS = [
  ["active", "Active"],
  ["mine", "Assigned to me"],
  ["resolved", "Resolved"],
  ["all", "All"],
] as const;

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ view?: string; severity?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "alerts:view")) redirect("/");
  const sp = await searchParams;
  const view = VIEWS.find(([k]) => k === sp.view)?.[0] ?? "active";
  const severity = ["CRITICAL", "WARNING", "INFO"].includes(sp.severity ?? "") ? (sp.severity as "CRITICAL") : undefined;
  const where: Prisma.AlertWhereInput = { ...(severity ? { severity } : {}) };
  if (view === "active") where.status = { not: "RESOLVED" };
  if (view === "resolved") where.status = "RESOLVED";
  if (view === "mine") Object.assign(where, { assigneeId: user.id, status: { not: "RESOLVED" } });

  const [alerts, counts] = await Promise.all([
    prisma.alert.findMany({
      where,
      orderBy: [{ status: "asc" }, { severity: "desc" }, { lastSeenAt: "desc" }],
      take: 200,
      include: { device: { select: { id: true, hostname: true } }, assignee: { select: { name: true } }, ticket: { select: { id: true, number: true } } },
    }),
    prisma.alert.groupBy({ by: ["severity"], where: { status: { not: "RESOLVED" } }, _count: true }),
  ]);
  const changes = await changesBeforeAlerts(alerts);
  const count = (s: string) => counts.find((c) => c.severity === s)?._count ?? 0;
  const manage = can(user.role, "alerts:manage");
  const q = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const next = { view, severity, ...patch };
    if (next.view && next.view !== "active") p.set("view", next.view);
    if (next.severity) p.set("severity", next.severity);
    return `/alerts${p.size ? `?${p}` : ""}`;
  };

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader
        title="Alerts"
        description={
          <>
            {count("CRITICAL")} critical and {count("WARNING")} warning alerts need attention. Alerts close on their own when the problem clears.{" "}
            {can(user.role, "alerts:configure") && (
              <Link href="/settings#alert-rules" className="text-primary underline underline-offset-2">
                Change alert thresholds
              </Link>
            )}
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border bg-surface p-0.5 text-sm">
          {VIEWS.map(([k, label]) => (
            <Link key={k} href={q({ view: k })} className={cn("rounded px-3 py-1.5", view === k ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground")}>
              {label}
            </Link>
          ))}
        </div>
        <div className="flex rounded-md border bg-surface p-0.5 text-sm">
          {[undefined, "CRITICAL", "WARNING"].map((s) => (
            <Link key={s ?? "any"} href={q({ severity: s })} className={cn("rounded px-3 py-1.5", severity === s ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground")}>
              {s ? s.charAt(0) + s.slice(1).toLowerCase() : "Any severity"}
            </Link>
          ))}
        </div>
      </div>
      <Card>
        {alerts.length === 0 ? (
          <EmptyState icon={<Bell />} title={view === "active" ? "No active alerts" : "No alerts here"}>
            {view === "active" ? "Everything looks healthy. Alerts appear for high CPU or memory, low disk space, stopped critical services, and devices that stop checking in." : undefined}
          </EmptyState>
        ) : (
          <div className="divide-y">
            {alerts.map((a) => (
              <div key={a.id} className={cn("flex flex-wrap items-start gap-3 px-4 py-3", a.status === "RESOLVED" && "opacity-70")}>
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", a.status === "RESOLVED" ? "bg-ok" : a.severity === "CRITICAL" ? "bg-crit" : a.severity === "WARNING" ? "bg-warn" : "bg-primary")} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{a.title}</span>
                    <Badge tone={a.status === "RESOLVED" ? "ok" : a.status === "ACKNOWLEDGED" ? "info" : "neutral"}>{enumLabel(a.status)}</Badge>
                    {a.ticket && (
                      <Link href={`/tickets/${a.ticket.id}`}>
                        <Badge tone="info">Ticket #{a.ticket.number}</Badge>
                      </Link>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    <Link href={`/devices/${a.device.id}?tab=alerts`} className="hover:text-primary">
                      {a.device.hostname}
                    </Link>{" "}
                    · {a.description} · first seen {relativeTime(a.detectedAt)}
                    {a.occurrences > 1 && a.status !== "RESOLVED" ? ` · still happening (${relativeTime(a.lastSeenAt)})` : ""}
                    {a.assignee ? ` · ${a.assignee.name}` : " · unassigned"}
                    {a.resolvedAt ? ` · resolved ${formatDateTime(a.resolvedAt)}` : ""}
                  </div>
                  {a.recommendation && a.status !== "RESOLVED" && <div className="mt-1 text-xs text-foreground/80">Suggested fix: {a.recommendation}</div>}
                  <ChangesBeforeAlert changes={changes.get(a.id) ?? []} deviceId={a.device.id} detectedAt={a.detectedAt} />
                </div>
                {manage && a.status !== "RESOLVED" && <AlertActions alertId={a.id} status={a.status} hasTicket={!!a.ticket} />}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

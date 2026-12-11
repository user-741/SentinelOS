import Link from "next/link";
import { ArrowRight, CheckCircle2, MonitorSmartphone } from "lucide-react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { isDesktopApp } from "@/lib/agent-config";
import { CategoryIcon } from "@/components/change-list";
import { describeChange } from "@/lib/changes";
import { GettingStarted } from "@/components/getting-started";
import { AddDeviceButton } from "@/components/add-device";
import { dashboardData, type AttentionItem } from "@/lib/queries/dashboard";
import { formatDateTime, formatPercent, relativeTime } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle, EmptyState, Meter, PageHeader } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/status";
import { UtilisationChart } from "@/components/charts";
import { AutoRefresh } from "@/components/auto-refresh";
import { cn } from "@/lib/utils";

export const metadata = { title: "Overview" };

const n = (v: number) => v.toLocaleString("en-AU");
const PLATFORM: Record<string, string> = { windows: "Windows", macos: "Mac", linux: "Linux" };

export default async function OverviewPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const d = await dashboardData();
  const canEnroll = can(user.role, "enrollment:manage");

  const summary =
    d.total === 0
      ? "No computers yet."
      : `${n(d.total)} ${d.total === 1 ? "computer" : "computers"}, ${n(d.online)} online. ` + (d.lastCheckIn ? `Last check-in ${relativeTime(d.lastCheckIn)}.` : "None has checked in yet.");

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        title="Overview"
        description={
          <>
            {summary}
            {d.stale > 0 && (
              <span className="text-warn">
                {" "}
                {n(d.stale)} {d.stale === 1 ? "is" : "are"} reporting late.
              </span>
            )}
          </>
        }
        actions={<AutoRefresh generatedAt={d.generatedAt.toISOString()} />}
      />

      <GettingStarted devices={d.total} {...d.onboarding} canEnroll={canEnroll} desktop={isDesktopApp()} />
      {d.total === 0 ? (
        <Card>
          <EmptyState icon={<MonitorSmartphone />} title="Add your first computer">
            <p>Install the agent on a Windows PC, Mac or Linux computer. It appears here within a minute and starts reporting its health, security and software.</p>
            {canEnroll ? (
              <div className="mt-4 flex justify-center">
                <AddDeviceButton />
              </div>
            ) : (
              <p className="mt-2">Ask an administrator to add computers.</p>
            )}
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-4">
            <Attention items={d.attention} checkedAt={d.generatedAt} />

            <Card>
              <CardHeader>
                <CardTitle>CPU and memory, last 24 hours</CardTitle>
                <span className="text-xs text-muted-foreground">Average of reporting computers, every 15 minutes</span>
              </CardHeader>
              <CardContent className="pt-3">
                {d.history.length ? <UtilisationChart data={d.history} height={220} /> : <EmptyState title="No readings in the last 24 hours" />}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Busiest computers</CardTitle>
                <Link href="/devices?sort=cpu&dir=desc" className="text-xs font-medium text-primary hover:underline">
                  All devices
                </Link>
              </CardHeader>
              {d.topUtilisation.length === 0 ? (
                <EmptyState title="No computer is reporting right now" />
              ) : (
                <table className="w-full text-[13px]">
                  <thead className="sr-only">
                    <tr>
                      <th>Computer</th>
                      <th>CPU</th>
                      <th>Memory</th>
                      <th>Disk</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {d.topUtilisation.map((r) => (
                      <tr key={r.id} className="hover:bg-accent/50">
                        <td className="max-w-0 py-2 pl-4 pr-3">
                          <Link href={`/devices/${r.id}`} className="block truncate font-medium hover:text-primary">
                            {r.hostname}
                          </Link>
                          <div className="truncate text-xs text-muted-foreground">{r.ownerName ?? "No owner set"}</div>
                        </td>
                        {(["cpu", "memory", "disk"] as const).map((k) => (
                          <td key={k} className="hidden px-3 py-2 sm:table-cell">
                            <div className="flex items-center gap-2">
                              <span className="w-9 text-xs text-muted-foreground">{k === "cpu" ? "CPU" : k === "memory" ? "Mem" : "Disk"}</span>
                              <Meter value={r[k]} />
                              <span className="tabular w-9 text-right text-xs">{formatPercent(r[k])}</span>
                            </div>
                          </td>
                        ))}
                        <td className="py-2 pl-3 pr-4 text-right">
                          <StatusBadge status={r.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>

          <div className="min-w-0 space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Fleet</CardTitle>
                <Link href="/devices" className="text-xs font-medium text-primary hover:underline">
                  {n(d.total)} devices
                </Link>
              </CardHeader>
              <CardContent className="space-y-5">
                <Breakdown
                  label="Status"
                  parts={[
                    { label: "Online", value: d.counts.ONLINE, tone: "bg-ok", href: "/devices?status=ONLINE" },
                    { label: "Warning", value: d.counts.WARNING, tone: "bg-warn", href: "/devices?status=WARNING" },
                    { label: "Critical", value: d.counts.CRITICAL, tone: "bg-crit", href: "/devices?status=CRITICAL" },
                    { label: "Maintenance", value: d.counts.MAINTENANCE, tone: "bg-maint", href: "/devices?status=MAINTENANCE" },
                    { label: "Offline", value: d.counts.OFFLINE, tone: "bg-[hsl(var(--chart-4))]", href: "/devices?status=OFFLINE" },
                  ]}
                  total={d.total}
                />
                <Breakdown
                  label="Security checks"
                  parts={[
                    { label: "Passing", value: d.compliance.compliant, tone: "bg-ok", href: "/devices?compliance=compliant" },
                    { label: "At risk", value: d.compliance.at_risk, tone: "bg-crit", href: "/devices?compliance=at_risk" },
                    { label: "Not reported", value: d.compliance.unknown, tone: "bg-[hsl(var(--chart-4))]", href: "/devices?compliance=unknown" },
                  ]}
                  total={d.total}
                />
                <dl className="grid grid-cols-3 gap-3 border-t pt-4 text-[13px]">
                  <Figure label="Avg CPU" value={formatPercent(d.avgCpu)} />
                  <Figure label="Avg memory" value={formatPercent(d.avgMemory)} />
                  <Figure label="Avg disk used" value={formatPercent(d.storage.avgUsed)} />
                </dl>
                <div className="border-t pt-4">
                  <div className="mb-2 text-xs font-medium text-muted-foreground">Operating systems</div>
                  <ul className="space-y-1 text-[13px]">
                    {d.os.slice(0, 5).map((o) => (
                      <li key={o.name} className="flex justify-between gap-3">
                        <span className="truncate">{o.name}</span>
                        <span className="tabular text-muted-foreground">{n(o.value)}</span>
                      </li>
                    ))}
                    {d.os.length > 5 && <li className="text-xs text-muted-foreground">and {d.os.length - 5} more</li>}
                  </ul>
                  {Object.keys(d.platforms).length > 1 && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {Object.entries(d.platforms)
                        .map(([k, v]) => `${n(v)} ${PLATFORM[k] ?? k}`)
                        .join(", ")}
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Latest alerts</CardTitle>
                <Link href="/alerts" className="text-xs font-medium text-primary hover:underline">
                  All alerts
                </Link>
              </CardHeader>
              {d.recentAlerts.length === 0 ? (
                <EmptyState title="No alerts">Alerts open when a computer runs short of disk or memory, a key service stops, or it stops checking in.</EmptyState>
              ) : (
                <ul className="divide-y">
                  {d.recentAlerts.map((a) => (
                    <li key={a.id}>
                      <Link href={`/devices/${a.device.id}?tab=alerts`} className="flex items-start gap-2.5 px-4 py-2 hover:bg-accent/50">
                        <span className={cn("mt-[7px] size-2 shrink-0", a.status === "RESOLVED" ? "bg-[hsl(var(--chart-4))]" : a.severity === "CRITICAL" ? "bg-crit" : a.severity === "WARNING" ? "bg-warn" : "bg-primary")} aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <div className={cn("truncate text-[13px]", a.status === "RESOLVED" && "text-muted-foreground line-through decoration-muted-foreground/40")}>{a.title}</div>
                          <div className="text-xs text-muted-foreground">
                            {a.device.hostname} · {relativeTime(a.detectedAt)}
                            {a.status === "RESOLVED" ? " · resolved" : a.status === "ACKNOWLEDGED" ? " · acknowledged" : ""}
                          </div>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>What changed</CardTitle>
              </CardHeader>
              {d.recentChanges.length === 0 ? (
                <EmptyState title="Nothing has changed yet">Software installs and updates, services and security settings that change on your computers are listed here.</EmptyState>
              ) : (
                <ul className="divide-y">
                  {d.recentChanges.map((c) => (
                    <li key={c.id}>
                      <Link href={`/devices/${c.device.id}?tab=changes`} className="flex items-start gap-2.5 px-4 py-2 hover:bg-accent/50">
                        <span className="mt-0.5">
                          <CategoryIcon category={c.category} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px]">{describeChange(c)}</div>
                          <div className="text-xs text-muted-foreground">
                            {c.device.hostname} · {relativeTime(c.detectedAt)}
                          </div>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

const MARK: Record<AttentionItem["severity"], string> = { crit: "bg-crit", warn: "bg-warn", info: "bg-[hsl(var(--chart-4))]" };

function Attention({ items, checkedAt }: { items: AttentionItem[]; checkedAt: Date }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Needs attention</CardTitle>
        <span className="text-xs text-muted-foreground">Most urgent first</span>
      </CardHeader>
      {items.length === 0 ? (
        <div className="flex items-center gap-3 px-4 py-5 text-[13px]">
          <CheckCircle2 className="size-5 shrink-0 text-ok" />
          <div>
            <div className="font-medium">Nothing needs you right now</div>
            <div className="text-xs text-muted-foreground">Checked {formatDateTime(checkedAt)}. Threats, alerts, deadlines, protection, disk space and offline computers are all clear.</div>
          </div>
        </div>
      ) : (
        <ul className="divide-y">
          {items.map((a) => (
            <li key={a.key} className="flex items-center gap-3 px-4 py-2.5">
              <span className={cn("size-2 shrink-0", MARK[a.severity])} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-medium">
                  <span className="sr-only">{a.severity === "crit" ? "Urgent: " : a.severity === "warn" ? "Important: " : ""}</span>
                  {a.title}
                </div>
                <div className="text-xs text-muted-foreground">{a.detail}</div>
              </div>
              <Link href={a.href} className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10">
                {a.action}
                <ArrowRight className="size-3.5" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Breakdown({ label, parts, total }: { label: string; parts: { label: string; value: number; tone: string; href: string }[]; total: number }) {
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div>
      <div className="mb-2 text-xs font-medium text-muted-foreground">{label}</div>
      <div className="flex h-2 gap-px overflow-hidden rounded-[1px] bg-muted" role="img" aria-label={shown.map((p) => `${p.label} ${p.value}`).join(", ")}>
        {shown.map((p) => (
          <div key={p.label} className={p.tone} style={{ width: `${(p.value / Math.max(1, total)) * 100}%` }} />
        ))}
      </div>
      <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
        {parts.map((p) => (
          <li key={p.label}>
            <Link href={p.href} className="flex items-center justify-between gap-2 hover:text-primary">
              <span className="flex items-center gap-1.5">
                <span className={cn("size-2", p.tone)} aria-hidden="true" />
                {p.label}
              </span>
              <span className="tabular text-muted-foreground">{p.value.toLocaleString("en-AU")}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="tabular mt-0.5 text-[15px] font-medium">{value}</dd>
    </div>
  );
}

import Link from "next/link";
import { AlertTriangle, Bell, Cpu, HardDrive, MemoryStick, MonitorSmartphone, ShieldCheck, Ticket, WifiOff, Wifi } from "lucide-react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { isDesktopApp } from "@/lib/agent-config";
import { CategoryIcon } from "@/components/change-list";
import { describeChange } from "@/lib/changes";
import { GettingStarted } from "@/components/getting-started";
import { AddDeviceButton } from "@/components/add-device";
import { dashboardData } from "@/lib/queries/dashboard";
import { formatDateTime, formatPercent, relativeTime, enumLabel } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/device-status";
import { Badge, Card, CardContent, CardHeader, CardTitle, EmptyState, Meter, PageHeader } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/status";
import { HorizontalBars, STATUS_COLORS, UtilisationChart } from "@/components/charts";
import { AutoRefresh } from "@/components/auto-refresh";
import { cn } from "@/lib/utils";

export const metadata = { title: "Overview" };

export default async function OverviewPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const d = await dashboardData();
  const canEnroll = can(user.role, "enrollment:manage");

  const healthData = (["ONLINE", "WARNING", "CRITICAL", "MAINTENANCE", "OFFLINE"] as const).map((s) => ({
    name: STATUS_LABEL[s],
    value: d.counts[s],
  }));

  return (
    <div className="mx-auto max-w-[1500px]">
      <PageHeader
        title="Overview"
        description={
          d.lastCheckIn ? (
            <>
              Last device check-in {relativeTime(d.lastCheckIn)} · {formatDateTime(d.lastCheckIn)}
              {d.stale > 0 && <span className="text-warn"> · {d.stale} device{d.stale === 1 ? "" : "s"} reporting late</span>}
            </>
          ) : (
            "No device has checked in yet."
          )
        }
        actions={<AutoRefresh generatedAt={d.generatedAt.toISOString()} />}
      />

      <GettingStarted devices={d.total} {...d.onboarding} canEnroll={canEnroll} desktop={isDesktopApp()} />
      {d.total === 0 ? (
        <Card>
          <EmptyState icon={<MonitorSmartphone />} title="No computers yet">
            <p>Add a Windows PC to start monitoring its health, security and software.</p>
            {canEnroll ? (
              <div className="mt-4 flex justify-center">
                <AddDeviceButton />
              </div>
            ) : (
              <p className="mt-2">Ask an administrator to add devices.</p>
            )}
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat href="/devices" label="Enrolled devices" value={d.total} icon={<MonitorSmartphone />} />
            <Stat href="/devices?status=ONLINE" label="Online" value={d.online} icon={<Wifi />} tone="ok" />
            <Stat href="/devices?status=OFFLINE" label="Offline" value={d.offline} icon={<WifiOff />} />
            <Stat href="/devices?status=ATTENTION" label="Online with issues" value={d.attention} icon={<AlertTriangle />} tone={d.attention ? "warn" : undefined} />
            <Stat href="/alerts" label="Critical alerts" value={d.criticalAlerts} icon={<Bell />} tone={d.criticalAlerts ? "crit" : undefined} />
            <Stat href="/tickets" label="Open tickets" value={d.openTickets} icon={<Ticket />} />
          </div>

          <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Card className="p-4">
              <div className="flex items-center justify-between text-muted-foreground [&_svg]:size-4">
                <span className="text-xs font-medium">Security compliance</span>
                <ShieldCheck />
              </div>
              <div className="tabular mt-2 text-2xl font-semibold">
                {d.compliance.compliant}
                <span className="text-base font-normal text-muted-foreground"> / {d.total} compliant</span>
              </div>
              <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="bg-ok" style={{ width: `${(d.compliance.compliant / Math.max(1, d.total)) * 100}%` }} />
                <div className="bg-crit" style={{ width: `${(d.compliance.at_risk / Math.max(1, d.total)) * 100}%` }} />
              </div>
              <div className="mt-2 text-xs text-muted-foreground">
                {d.compliance.at_risk > 0 ? (
                  <Link href="/devices?compliance=at_risk" className="text-crit underline underline-offset-2">
                    {d.compliance.at_risk} at risk
                  </Link>
                ) : (
                  "No devices at risk"
                )}
                {d.compliance.unknown > 0 && ` · ${d.compliance.unknown} not reported yet`}
              </div>
            </Card>
            <Gauge label="Average CPU" value={d.avgCpu} icon={<Cpu />} sub="Across reporting devices" />
            <Gauge label="Average memory" value={d.avgMemory} icon={<MemoryStick />} sub="Across reporting devices" />
            <Gauge
              label="Storage used (avg)"
              value={d.storage.avgUsed}
              icon={<HardDrive />}
              sub={
                d.storage.lowSpace > 0 ? (
                  <span className="text-warn">{d.storage.lowSpace} device{d.storage.lowSpace === 1 ? "" : "s"} under 10% free</span>
                ) : (
                  `All ${d.storage.reporting} reporting devices have 10%+ free`
                )
              }
            />
          </div>

          <div className="mt-3 grid gap-3 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader>
                <CardTitle>Fleet CPU and memory · last 24 hours</CardTitle>
                <span className="text-xs text-muted-foreground">15-minute averages</span>
              </CardHeader>
              <CardContent>
                {d.history.length ? (
                  <UtilisationChart data={d.history} />
                ) : (
                  <EmptyState title="No metrics in the last 24 hours" />
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Device health</CardTitle>
              </CardHeader>
              <CardContent>
                <HorizontalBars data={healthData} colorBy={STATUS_COLORS} height={220} />
              </CardContent>
            </Card>
          </div>

          <div className="mt-3 grid gap-3 xl:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Operating systems</CardTitle>
              </CardHeader>
              <CardContent>
                <HorizontalBars data={d.os} height={Math.max(120, d.os.length * 38)} />
              </CardContent>
            </Card>
            <Card className="xl:col-span-2">
              <CardHeader>
                <CardTitle>Highest resource utilisation</CardTitle>
                <Link href="/devices?sort=cpu&dir=desc" className="text-xs text-primary hover:underline">
                  View all
                </Link>
              </CardHeader>
              <div className="divide-y">
                {d.topUtilisation.length === 0 && <EmptyState title="No devices are reporting metrics" />}
                {d.topUtilisation.map((r) => (
                  <Link key={r.id} href={`/devices/${r.id}`} className="grid grid-cols-[1fr_auto] items-center gap-4 px-4 py-2.5 hover:bg-accent/40 sm:grid-cols-[1.4fr_repeat(3,1fr)_auto]">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{r.hostname}</div>
                      <div className="truncate text-xs text-muted-foreground">{r.ownerName ?? "Unassigned"}</div>
                    </div>
                    {(["cpu", "memory", "disk"] as const).map((k) => (
                      <div key={k} className="hidden items-center gap-2 sm:flex">
                        <span className="w-8 text-[11px] uppercase text-muted-foreground">{k === "memory" ? "RAM" : k}</span>
                        <Meter value={r[k]} />
                        <span className="tabular w-9 text-right text-xs">{formatPercent(r[k])}</span>
                      </div>
                    ))}
                    <StatusBadge status={r.status} />
                  </Link>
                ))}
              </div>
            </Card>
          </div>

          <div className="mt-3 grid gap-3 xl:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Recent alerts</CardTitle>
                <Link href="/alerts" className="text-xs text-primary hover:underline">
                  All alerts
                </Link>
              </CardHeader>
              <div className="divide-y">
                {d.recentAlerts.length === 0 && <EmptyState title="No alerts">Alerts appear when a device has high CPU or memory, low disk space, a stopped critical service, or stops checking in.</EmptyState>}
                {d.recentAlerts.map((a) => (
                  <Link key={a.id} href={`/devices/${a.device.id}`} className="flex items-start gap-3 px-4 py-2.5 hover:bg-accent/40">
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", a.severity === "CRITICAL" ? "bg-crit" : a.severity === "WARNING" ? "bg-warn" : "bg-primary")} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">{a.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {a.device.hostname} · {relativeTime(a.detectedAt)}
                      </div>
                    </div>
                    <Badge tone={a.status === "RESOLVED" ? "ok" : a.status === "ACKNOWLEDGED" ? "info" : "neutral"}>{enumLabel(a.status)}</Badge>
                  </Link>
                ))}
              </div>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Recent administrative activity</CardTitle>
                <Link href="/audit" className="text-xs text-primary hover:underline">
                  Audit log
                </Link>
              </CardHeader>
              <div className="divide-y">
                {d.recentActivity.length === 0 && <EmptyState title="No activity recorded" />}
                {d.recentActivity.map((e) => (
                  <div key={String(e.id)} className="flex items-center gap-3 px-4 py-2.5">
                    <span className={cn("size-1.5 shrink-0 rounded-full", e.success ? "bg-ok" : "bg-crit")} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-xs">{e.action}</div>
                      <div className="truncate text-xs text-muted-foreground">{e.actorEmail ?? "system"}</div>
                    </div>
                    <span className="text-xs text-muted-foreground">{relativeTime(e.occurredAt)}</span>
                  </div>
                ))}
              </div>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Recent changes</CardTitle>
              </CardHeader>
              <div className="divide-y">
                {d.recentChanges.length === 0 && (
                  <EmptyState title="No changes recorded yet">Software installs, updates, service and security setting changes on your PCs appear here.</EmptyState>
                )}
                {d.recentChanges.map((c) => (
                  <Link key={c.id} href={`/devices/${c.device.id}?tab=changes`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent/40">
                    <CategoryIcon category={c.category} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">{describeChange(c)}</div>
                      <div className="text-xs text-muted-foreground">{c.device.hostname}</div>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(c.detectedAt)}</span>
                  </Link>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, icon, tone, href }: { label: string; value: number; icon: React.ReactNode; tone?: "ok" | "warn" | "crit"; href?: string }) {
  const inner = (
    <Card className={cn("h-full p-4 transition-colors", href && "hover:border-primary/40")}>
      <div className="flex items-center justify-between text-muted-foreground [&_svg]:size-4">
        <span className="text-xs font-medium">{label}</span>
        {icon}
      </div>
      <div className={cn("tabular mt-2 text-2xl font-semibold", tone === "ok" && "text-ok", tone === "warn" && "text-warn", tone === "crit" && "text-crit")}>{value}</div>
    </Card>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

function Gauge({ label, value, icon, sub }: { label: string; value: number | null; icon: React.ReactNode; sub: React.ReactNode }) {
  const v = value ?? 0;
  const tone = value === null ? "bg-muted" : v >= 90 ? "bg-crit" : v >= 75 ? "bg-warn" : "bg-primary";
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between text-muted-foreground [&_svg]:size-4">
        <span className="text-xs font-medium">{label}</span>
        {icon}
      </div>
      <div className="tabular mt-2 text-2xl font-semibold">{formatPercent(value)}</div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full", tone)} style={{ width: `${Math.min(100, v)}%` }} />
      </div>
      <div className="mt-2 text-xs text-muted-foreground">{sub}</div>
    </Card>
  );
}


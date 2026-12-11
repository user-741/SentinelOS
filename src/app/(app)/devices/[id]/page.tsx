import Link from "next/link";
import { agentProblems, threatHandled, THREAT_STATUS, unusualAdmins, type AgentHealth } from "@/lib/security";
import { FixButton } from "./fix-button";
import { FIXES_FOR_ALERT, parseFixResult, RESULT_TEXT, showValue, TROUBLESHOOT_KEYS } from "@/lib/fix-result";
import { RemoteDesktopButton } from "./remote-desktop";
import { rdpState } from "@/lib/rdp";
import { localNetworks } from "@/lib/local-networks";
import { IsolationControls } from "./isolation";
import { AgentProtectionPanel } from "./agent-protection";
import { protectionEnabled } from "@/lib/agent-protection";
import { isNewer } from "@/lib/version-compare";
import { AskAi } from "@/components/ask-ai";
import { actionLabel, detailsText } from "@/lib/audit-format";
import { getAi } from "@/lib/ai";
import { DeviceUpdateButtons } from "@/app/(app)/updates/update-actions";
import { parseInstallResult } from "@/lib/updates";
import { CategoryIcon, CATEGORY_LABEL, ChangesBeforeAlert } from "@/components/change-list";
import { changesBeforeAlerts } from "@/lib/queries/changes";
import { describeChange, LOOKBACK_HOURS } from "@/lib/changes";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft, Download, History, ShieldAlert, ShieldCheck, ShieldQuestion, TerminalSquare } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { postureChecks, type PostureReport } from "@/lib/posture";
import { CommandConsole } from "./command-console";
import { AlertActions } from "@/components/alert-actions";
import { deviceHistory, getDevice, RANGES, type RangeKey } from "@/lib/queries/device-detail";
import { formatBytes, formatDateTime, formatPercent, relativeTime, enumLabel } from "@/lib/format";
import { idSchema } from "@/lib/validation";
import { SummaryStrip, buttonVariants, Badge, Button, Card, CardContent, CardHeader, CardTitle, EmptyState, Table, Td, Th } from "@/components/ui/primitives";
import { FreshnessTag, HealthScore, StatusBadge } from "@/components/status";
import { NetworkChart, UtilisationChart } from "@/components/charts";
import { AutoRefresh } from "@/components/auto-refresh";
import { DeviceManagePanel } from "./manage-panel";
import { cn } from "@/lib/utils";

const TABS = [
  ["overview", "Overview"],
  ["security", "Security"],
  ["alerts", "Alerts"],
  ["troubleshoot", "Troubleshoot"],
  ["changes", "Changes"],
  ["commands", "Commands"],
  ["performance", "Performance"],
  ["hardware", "Hardware"],
  ["processes", "Processes"],
  ["applications", "Applications"],
  ["services", "Services"],
  ["network", "Network"],
  ["events", "Events"],
  ["activity", "Activity"],
] as const;
type Tab = (typeof TABS)[number][0];

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; range?: string; category?: string; before?: string }> };

export async function generateMetadata({ params }: Props) {
  if (!(await getCurrentUser())) return { title: "Device" };
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return { title: "Device" };
  const d = await prisma.device.findUnique({ where: { id: id.data }, select: { hostname: true } });
  return { title: d?.hostname ?? "Device" };
}

export default async function DevicePage({ params, searchParams }: Props) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const parsedId = idSchema.safeParse((await params).id);
  if (!parsedId.success) notFound();
  const id = parsedId.data;
  const sp = await searchParams;
  let tab: Tab = (TABS.find(([k]) => k === sp.tab)?.[0] ?? "overview") as Tab;
  const range: RangeKey = sp.range && sp.range in RANGES ? (sp.range as RangeKey) : "24h";

  const data = await getDevice(id);
  if (!data) notFound();
  // Security checks and Windows troubleshooting don't apply to Mac and Linux yet.
  const tabs = TABS.filter(([k]) => data.device.platform === "windows" || (k !== "security" && k !== "troubleshoot"));
  if (!tabs.some(([k]) => k === tab)) tab = "overview";
  const { device, latest, status, health } = data;

  await prisma.device.update({ where: { id }, data: { lastAccessedAt: new Date() } });

  const [employees, groups] = can(user.role, "devices:update")
    ? await Promise.all([
        prisma.employee.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, department: true } }),
        prisma.deviceGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
      ])
    : [[], []];

  const tabHref = (t: Tab, extra = "") => `/devices/${id}?tab=${t}${extra}`;
  const agentHealth = (device.agentHealth ?? null) as AgentHealth | null;
  const protectOn = await protectionEnabled();
  const protectState =
    device.platform !== "windows" ? "unsupported" : !protectOn ? "off" : agentHealth?.protection?.on ? (agentHealth.protection.error ? "error" : "on") : !device.agentVersion || isNewer("0.7.0", device.agentVersion) ? "old" : "pending";
  const aiOn = !!(await getAi())?.enabled;
  const pendingIsolation =
    (
      await prisma.commandExecution.findFirst({
        where: { deviceId: id, status: { in: ["QUEUED", "DISPATCHED", "RUNNING"] }, template: { key: { in: ["isolate-device", "release-isolation"] } } },
        select: { template: { select: { key: true } } },
      })
    )?.template.key ?? null;

  return (
    <div className="mx-auto max-w-[1500px]">
      <Link href="/devices" className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-3.5" /> All devices
      </Link>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">{device.hostname}</h1>
            <StatusBadge status={status} />
            {device.maintenanceMode && <span className="text-xs text-maint">Alerts paused for maintenance</span>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span>
              {device.osName} {device.osVersion}
            </span>
            <span className="font-mono text-xs">{device.ipAddress ?? "no IP"}</span>
            <span>
              Last check-in {relativeTime(device.lastSeenAt)} <FreshnessTag freshness={data.freshness} />
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {can(user.role, "remote:connect") && (
            <RemoteDesktopButton
              deviceId={id}
              hostname={device.hostname}
              state={rdpState(device, localNetworks())}
              canEnable={can(user.role, "commands:execute")}
              rustdesk={device.platform === "windows" ? { id: device.rustdeskId, version: device.rustdeskVersion, pending: !device.rustdeskId && (await prisma.commandExecution.count({ where: { deviceId: id, template: { key: "setup-remote-control" }, status: { in: ["QUEUED", "RUNNING"] } } })) > 0 } : null}
            />
          )}
          {can(user.role, "commands:execute") && (
            <Link href={tabHref("commands")} className={buttonVariants({ variant: "secondary" })}>
              <TerminalSquare className="size-4" /> Run command
            </Link>
          )}
        </div>
      </div>

      {device.isolatedAt && (
        <IsolationControls deviceId={id} hostname={device.hostname} isolatedSince={device.isolatedAt.toISOString()} pending={pendingIsolation} canIsolate={can(user.role, "commands:destructive")} canRelease={can(user.role, "commands:execute")} />
      )}

      <nav className="mb-4 flex overflow-x-auto border-b scrollbar-thin" aria-label="Device sections">
        {tabs.map(([k, label]) => (
          <Link
            key={k}
            href={tabHref(k)}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-2.5 py-2 text-[13.5px] transition-colors",
              tab === k ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {label}
          </Link>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="grid gap-3 xl:grid-cols-3">
          <div className="space-y-3 xl:col-span-2">
            <SummaryStrip
              className="sm:grid-cols-4 lg:grid-cols-4"
              items={[
                { label: "Health score", value: <HealthScore score={health} /> },
                { label: "CPU", value: status === "OFFLINE" ? "-" : formatPercent(latest?.cpuPercent) },
                { label: "Memory", value: status === "OFFLINE" ? "-" : formatPercent(latest?.memoryPercent) },
                { label: "Disk used", value: formatPercent(latest?.diskPercent), sub: device.freeDiskBytes ? `${formatBytes(device.freeDiskBytes)} free` : undefined },
              ]}
            />
            <Card>
              <CardHeader>
                <CardTitle>CPU and memory · last 24 hours</CardTitle>
                <Link className="text-xs text-primary hover:underline" href={tabHref("performance")}>
                  More ranges
                </Link>
              </CardHeader>
              <CardContent>
                <HistoryBlock id={id} range="24h" />
              </CardContent>
            </Card>
          </div>
          <div className="space-y-3">
            {aiOn && (
              <Card>
                <CardContent className="pt-4">
                  <AskAi kind="device" id={id} />
                </CardContent>
              </Card>
            )}
            <AgentHealthCard
              health={device.agentHealth as AgentHealth | null}
              version={device.agentVersion}
              lastSeenAt={device.lastSeenAt}
              offline={status === "OFFLINE"}
              troubleshootHref={tabHref("troubleshoot")}
            />
            <Card>
              <CardHeader>
                <CardTitle>Summary</CardTitle>
              </CardHeader>
              <CardContent>
                <Facts
                  rows={[
                    ["Owner", device.owner ? `${device.owner.name} (${device.owner.department})` : "Unassigned"],
                    ["Group", device.group?.name ?? "None"],
                    ["Last check-in", formatDateTime(device.lastSeenAt)],
                    ["Added", formatDateTime(device.enrolledAt)],
                    ["Agent version", device.agentVersion ?? "-"],
                    ["Check-in every", `${device.heartbeatIntervalSec} seconds`],
                    ["Device ID", <span key="id" className="font-mono text-xs">{device.id}</span>],
                    ["Agent ID", <span key="aid" className="font-mono text-xs">{device.agentDeviceId}</span>],
                  ]}
                />
              </CardContent>
            </Card>
            {can(user.role, "devices:update") && (
              <DeviceManagePanel
                device={{ id: device.id, hostname: device.hostname, ownerId: device.ownerId, groupId: device.groupId, tags: device.tags, maintenanceMode: device.maintenanceMode }}
                employees={employees}
                groups={groups}
                canDelete={can(user.role, "devices:delete")}
              />
            )}
          </div>
        </div>
      )}

      {tab === "hardware" && (
        <Card>
          <CardContent>
            <Facts
              rows={[
                ["Manufacturer", device.manufacturer ?? "-"],
                ["Model", device.model ?? "-"],
                ["Serial number", device.serialNumber ?? "-"],
                ["Processor", device.cpuModel ?? "-"],
                ["Logical cores", device.cpuCores?.toString() ?? "-"],
                ["Installed RAM", formatBytes(device.totalRamBytes)],
                ["System disk capacity", formatBytes(device.totalDiskBytes)],
                ["System disk free", formatBytes(device.freeDiskBytes)],
                ["Operating system", `${device.osName} ${device.osVersion}`],
                ["OS build", device.osBuild ?? "-"],
                ["MAC address", <span key="mac" className="font-mono text-xs">{device.macAddress ?? "-"}</span>],
              ]}
            />
          </CardContent>
        </Card>
      )}

      {tab === "performance" && (
        <div className="space-y-3">
          <div className="flex items-center gap-1">
            {(Object.keys(RANGES) as RangeKey[]).map((r) => (
              <Link key={r} href={tabHref("performance", `&range=${r}`)} className={cn("rounded-md border px-3 py-1 text-xs", r === range ? "border-primary/50 bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}>
                {r}
              </Link>
            ))}
            <div className="ml-auto">
              <AutoRefresh generatedAt={new Date().toISOString()} />
            </div>
          </div>
          <PerformanceBlock id={id} range={range} />
        </div>
      )}

      {tab === "processes" && <ProcessesTab id={id} />}
      {tab === "applications" && <ApplicationsTab id={id} />}
      {tab === "services" && <ServicesTab id={id} />}
      {tab === "network" && <NetworkTab id={id} />}
      {tab === "security" && (
        <div className="space-y-4">
          <PostureTab posture={device.posture as PostureReport | null} reportedAt={device.postureAt} />
          <ThreatsAndAdmins posture={device.posture as PostureReport | null} />
          {!device.isolatedAt && device.platform === "windows" && <IsolationControls deviceId={id} hostname={device.hostname} isolatedSince={null} pending={pendingIsolation} canIsolate={can(user.role, "commands:destructive")} canRelease={can(user.role, "commands:execute")} />}
          <AgentProtectionPanel deviceId={id} state={protectState} error={agentHealth?.protection?.error ?? null} removedAt={agentHealth?.removedAt ?? null} removedBy={agentHealth?.removedBy ?? null} canSeeCode={can(user.role, "devices:delete")} />
          <UpdatesSection id={id} scannedAt={device.updatesScannedAt} canRun={can(user.role, "commands:execute")} />
        </div>
      )}
      {tab === "events" && <SecurityTab id={id} />}
      {tab === "alerts" && <AlertsTab id={id} canManage={can(user.role, "alerts:manage")} aiOn={aiOn} />}
      {tab === "troubleshoot" && <TroubleshootTab id={id} canRun={can(user.role, "commands:execute")} canDestructive={can(user.role, "commands:destructive")} />}
      {tab === "changes" && <ChangesTab id={id} category={sp.category} before={sp.before} canExport={can(user.role, "reports:export")} />}
      {tab === "commands" &&
        (can(user.role, "commands:view") ? (
          <CommandConsole deviceId={id} canRun={can(user.role, "commands:execute")} canRunDestructive={can(user.role, "commands:destructive")} offline={status === "OFFLINE"} />
        ) : (
          <Card>
            <EmptyState title="You don't have access to remote commands" />
          </Card>
        ))}
      {tab === "activity" && <ActivityTab id={id} />}
    </div>
  );
}

/* ---------- blocks ---------- */

function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(120px,auto)_1fr] gap-x-4 gap-y-2.5 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

async function HistoryBlock({ id, range }: { id: string; range: RangeKey }) {
  const h = await deviceHistory(id, range);
  if (!h.length) return <EmptyState title="No metrics recorded in this period" />;
  return <UtilisationChart data={h} spanHours={RANGES[range]} />;
}

async function PerformanceBlock({ id, range }: { id: string; range: RangeKey }) {
  const h = await deviceHistory(id, range);
  if (!h.length)
    return (
      <Card>
        <EmptyState title="No metrics recorded in this period" />
      </Card>
    );
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>CPU and memory</CardTitle>
        </CardHeader>
        <CardContent>
          <UtilisationChart data={h} spanHours={RANGES[range]} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>System disk used</CardTitle>
        </CardHeader>
        <CardContent>
          <UtilisationChart data={h} spanHours={RANGES[range]} series={["disk"]} />
        </CardContent>
      </Card>
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle>Network throughput</CardTitle>
        </CardHeader>
        <CardContent>
          <NetworkChart data={h} />
        </CardContent>
      </Card>
    </div>
  );
}

const NO_AGENT = "The agent has not reported this yet. Inventory is collected a few minutes after install, then every hour.";

async function ProcessesTab({ id }: { id: string }) {
  const snap = await prisma.processSnapshot.findFirst({ where: { deviceId: id }, orderBy: { collectedAt: "desc" } });
  const procs = ((snap?.processes as { pid: number; name: string; cpuPercent: number; memoryBytes: number; user?: string }[]) ?? []).sort((a, b) => b.cpuPercent - a.cpuPercent);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Running processes</CardTitle>
        {snap && <span className="text-xs text-muted-foreground">Snapshot {relativeTime(snap.collectedAt)} · {procs.length} processes</span>}
      </CardHeader>
      {!procs.length ? (
        <EmptyState title="No process snapshot">{NO_AGENT}</EmptyState>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Process</Th>
              <Th>PID</Th>
              <Th>User</Th>
              <Th className="text-right">CPU</Th>
              <Th className="text-right">Memory</Th>
            </tr>
          </thead>
          <tbody>
            {procs.map((p) => (
              <tr key={p.pid}>
                <Td className="font-medium">{p.name}</Td>
                <Td className="tabular text-muted-foreground">{p.pid}</Td>
                <Td className="text-muted-foreground">{p.user ?? "-"}</Td>
                <Td className="tabular text-right">{p.cpuPercent.toFixed(1)}%</Td>
                <Td className="tabular text-right">{formatBytes(p.memoryBytes)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

async function ApplicationsTab({ id }: { id: string }) {
  const apps = await prisma.installedApplication.findMany({ where: { deviceId: id }, orderBy: { name: "asc" } });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Installed applications</CardTitle>
        <span className="text-xs text-muted-foreground">{apps.length} applications</span>
      </CardHeader>
      {!apps.length ? (
        <EmptyState title="No application inventory">{NO_AGENT}</EmptyState>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Version</Th>
              <Th>Publisher</Th>
              <Th>Installed</Th>
              <Th>Last inventoried</Th>
            </tr>
          </thead>
          <tbody>
            {apps.map((a) => (
              <tr key={a.id}>
                <Td className="font-medium">{a.name}</Td>
                <Td className="font-mono text-xs">{a.version ?? "-"}</Td>
                <Td className="text-muted-foreground">{a.publisher ?? "-"}</Td>
                <Td className="text-muted-foreground">{a.installDate ? a.installDate.toLocaleDateString("en-AU") : "-"}</Td>
                <Td className="text-muted-foreground">{relativeTime(a.lastSeenAt)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

async function ServicesTab({ id }: { id: string }) {
  const svcs = await prisma.windowsService.findMany({ where: { deviceId: id }, orderBy: [{ isCritical: "desc" }, { displayName: "asc" }] });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Windows services</CardTitle>
        <span className="text-xs text-muted-foreground">Monitored services only</span>
      </CardHeader>
      {!svcs.length ? (
        <EmptyState title="No service data">{NO_AGENT}</EmptyState>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Service</Th>
              <Th>Name</Th>
              <Th>State</Th>
              <Th>Start type</Th>
              <Th>Updated</Th>
            </tr>
          </thead>
          <tbody>
            {svcs.map((s) => (
              <tr key={s.id}>
                <Td className="font-medium">
                  {s.displayName} {s.isCritical && <Badge className="ml-1">critical</Badge>}
                </Td>
                <Td className="font-mono text-xs text-muted-foreground">{s.name}</Td>
                <Td>
                  <Badge tone={s.state === "RUNNING" ? "ok" : s.state === "STOPPED" ? (s.isCritical && s.startType === "Automatic" ? "crit" : "neutral") : "warn"}>
                    {enumLabel(s.state)}
                  </Badge>
                </Td>
                <Td className="text-muted-foreground">{s.startType}</Td>
                <Td className="text-muted-foreground">{relativeTime(s.updatedAt)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

async function NetworkTab({ id }: { id: string }) {
  const nics = await prisma.networkInterface.findMany({ where: { deviceId: id }, orderBy: { name: "asc" } });
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {!nics.length && (
        <Card className="lg:col-span-2">
          <EmptyState title="No network interfaces reported">{NO_AGENT}</EmptyState>
        </Card>
      )}
      {nics.map((n) => (
        <Card key={n.id}>
          <CardHeader>
            <CardTitle>{n.name}</CardTitle>
            <Badge tone={n.isUp ? "ok" : "neutral"}>{n.isUp ? "up" : "down"}</Badge>
          </CardHeader>
          <CardContent>
            <Facts
              rows={[
                ["MAC", <span key="m" className="font-mono text-xs">{n.macAddress ?? "-"}</span>],
                ["IPv4", <span key="4" className="font-mono text-xs">{n.ipv4.join(", ") || "-"}</span>],
                ["IPv6", <span key="6" className="break-all font-mono text-xs">{n.ipv6.join(", ") || "-"}</span>],
                ["Gateway", <span key="g" className="font-mono text-xs">{n.gateway ?? "-"}</span>],
                ["DNS servers", <span key="d" className="font-mono text-xs">{n.dnsServers.join(", ") || "-"}</span>],
                ["Link speed", n.speedMbps ? `${n.speedMbps} Mbps` : "-"],
              ]}
            />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

async function SecurityTab({ id }: { id: string }) {
  const events = await prisma.securityEvent.findMany({ where: { deviceId: id }, orderBy: { occurredAt: "desc" }, take: 100 });
  const tone = { INFO: "neutral", WARNING: "warn", ERROR: "crit", CRITICAL: "crit" } as const;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Event log</CardTitle>
        <span className="text-xs text-muted-foreground">Failed sign-ins, lockouts and system errors · latest 100</span>
      </CardHeader>
      {!events.length ? (
        <EmptyState title="No events">No failed sign-ins, lockouts or system errors in the last 30 days.</EmptyState>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Time</Th>
              <Th>Level</Th>
              <Th>Source</Th>
              <Th>Event ID</Th>
              <Th>Message</Th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <Td className="text-muted-foreground">{formatDateTime(e.occurredAt)}</Td>
                <Td>
                  <Badge tone={tone[e.level]}>{enumLabel(e.level)}</Badge>
                </Td>
                <Td>{e.source}</Td>
                <Td className="tabular">{e.eventId ?? "-"}</Td>
                <Td className="max-w-[480px] truncate whitespace-normal text-muted-foreground">{e.message}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

function PostureTab({ posture, reportedAt }: { posture: PostureReport | null; reportedAt: Date | null }) {
  if (!posture)
    return (
      <Card>
        <EmptyState icon={<ShieldQuestion />} title="No security report yet">
          The agent sends a security report a few minutes after it is installed, then every hour.
        </EmptyState>
      </Card>
    );
  const checks = postureChecks(posture);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Security checks</CardTitle>
        <span className="text-xs text-muted-foreground">Reported {relativeTime(reportedAt)}</span>
      </CardHeader>
      <div className="divide-y">
        {checks.map((c) => (
          <div key={c.key} className="flex items-start gap-3 px-4 py-3">
            {c.ok === true ? <ShieldCheck className="mt-0.5 size-5 shrink-0 text-ok" /> : c.ok === false ? <ShieldAlert className="mt-0.5 size-5 shrink-0 text-crit" /> : <ShieldQuestion className="mt-0.5 size-5 shrink-0 text-muted-foreground" />}
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{c.label}</div>
              <div className="text-sm text-muted-foreground">{c.detail}</div>
              {c.ok === false && <div className="mt-1 text-xs text-foreground/80">How to fix: {c.fix}</div>}
            </div>
            <Badge tone={c.ok === true ? "ok" : c.ok === false ? "crit" : "neutral"}>{c.ok === true ? "Pass" : c.ok === false ? "Fail" : "Unknown"}</Badge>
          </div>
        ))}
      </div>
    </Card>
  );
}

async function AlertsTab({ id, canManage, aiOn }: { id: string; canManage: boolean; aiOn: boolean }) {
  const alerts = await prisma.alert.findMany({ where: { deviceId: id }, orderBy: [{ status: "asc" }, { detectedAt: "desc" }], take: 100, include: { assignee: { select: { name: true } } } });
  const changes = await changesBeforeAlerts(alerts);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Alerts for this device</CardTitle>
        <Link href={`/alerts`} className="text-xs text-primary hover:underline">
          All alerts
        </Link>
      </CardHeader>
      {!alerts.length ? (
        <EmptyState title="No alerts for this device" />
      ) : (
        <div className="divide-y">
          {alerts.map((a) => (
            <div key={a.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Badge tone={a.severity === "CRITICAL" ? "crit" : a.severity === "WARNING" ? "warn" : "info"}>{enumLabel(a.severity)}</Badge>
                  <span className="text-sm font-medium">{a.title}</span>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {enumLabel(a.status)} · detected {formatDateTime(a.detectedAt)}
                  {a.resolvedAt ? ` · resolved ${formatDateTime(a.resolvedAt)}` : ""}
                  {a.assignee ? ` · assigned to ${a.assignee.name}` : ""}
                </div>
                {a.recommendation && a.status !== "RESOLVED" && <div className="mt-1 text-xs text-foreground/80">Suggested fix: {a.recommendation}</div>}
                <ChangesBeforeAlert changes={changes.get(a.id) ?? []} deviceId={id} detectedAt={a.detectedAt} />
                {aiOn && a.status !== "RESOLVED" && (
                  <div className="mt-2">
                    <AskAi kind="alert" id={a.id} />
                  </div>
                )}
              </div>
              {canManage && a.status !== "RESOLVED" && <AlertActions alertId={a.id} status={a.status} />}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function ThreatsAndAdmins({ posture }: { posture: PostureReport | null }) {
  if (!posture) return null;
  const threats = posture.threats ?? [];
  const admins = posture.localAdmins ?? [];
  const unusual = new Set(unusualAdmins(admins));
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Microsoft Defender detections (30 days)</CardTitle>
        </CardHeader>
        {threats.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-muted-foreground">Nothing found.</p>
        ) : (
          <ul className="divide-y">
            {threats.map((t, i) => (
              <li key={`${t.id}-${i}`} className="px-4 py-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{t.name || "Unknown threat"}</span>
                  <Badge tone={threatHandled(t.status) ? "ok" : "crit"}>{THREAT_STATUS[t.status ?? 0] ?? "Unknown"}</Badge>
                  <span className="text-xs text-muted-foreground">{t.detectedAt ? relativeTime(new Date(t.detectedAt)) : ""}</span>
                </div>
                {t.resources?.[0] && <div className="truncate font-mono text-xs text-muted-foreground">{t.resources[0]}</div>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Local administrators</CardTitle>
          {posture.directory?.joined ? <Badge>Domain: {posture.directory.domain}</Badge> : posture.directory?.joined === false ? <Badge>Not on a domain</Badge> : null}
        </CardHeader>
        {admins.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-muted-foreground">Not reported yet.</p>
        ) : (
          <ul className="divide-y">
            {admins.map((a) => (
              <li key={a.name} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                <span className="font-mono text-xs">{a.name}</span>
                {unusual.has(a.name ?? "") ? <Badge tone="warn">Review</Badge> : <Badge>Expected</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function AgentHealthCard({ health, version, lastSeenAt, offline, troubleshootHref }: { health: AgentHealth | null; version: string | null; lastSeenAt: Date | null; offline: boolean; troubleshootHref: string }) {
  const problems = agentProblems(health, version);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Agent health</CardTitle>
        {offline ? <Badge tone="crit">Not reporting</Badge> : problems.length ? <Badge tone="warn">Needs attention</Badge> : health ? <Badge tone="ok">Healthy</Badge> : <Badge>No report yet</Badge>}
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {offline ? (
          <>
            <p>The agent hasn&apos;t checked in since {lastSeenAt ? relativeTime(lastSeenAt) : "it was installed"}.</p>
            <ol className="list-decimal space-y-0.5 pl-5 text-xs text-muted-foreground">
              <li>Check the PC is on and connected to the network.</li>
              <li>If it is, its watchdog restarts the agent within 30 minutes.</li>
              <li>Still nothing? Reinstall with Add device on that PC. It reconnects to this record and keeps its history.</li>
            </ol>
          </>
        ) : problems.length ? (
          <>
            <ul className="list-disc space-y-0.5 pl-5">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <Link href={troubleshootHref} className="text-xs text-primary underline underline-offset-2">
              Repair the agent
            </Link>
          </>
        ) : !health ? (
          <p className="text-xs text-muted-foreground">Run times, errors and self-repairs appear here after the agent&apos;s first full report, usually within a few minutes.</p>
        ) : null}
        {health && (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            <dt className="text-muted-foreground">Version</dt>
            <dd>{version ?? "-"}</dd>
            <dt className="text-muted-foreground">Each run takes</dt>
            <dd>{health.lastRunMs ? `${(health.lastRunMs / 1000).toFixed(1)} s` : "-"}</dd>
            <dt className="text-muted-foreground">Failed runs (24 h)</dt>
            <dd>{health.errors24h ?? 0}</dd>
            <dt className="text-muted-foreground">Watchdog</dt>
            <dd>{health.watchdogTask === true ? "In place" : health.watchdogTask === false ? "Missing" : "-"}</dd>
            <dt className="text-muted-foreground">Self-repairs (24 h)</dt>
            <dd>{health.repairs?.length ?? 0}</dd>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

async function TroubleshootTab({ id, canRun, canDestructive }: { id: string; canRun: boolean; canDestructive: boolean }) {
  const [templates, runs, openAlerts] = await Promise.all([
    prisma.commandTemplate.findMany({ where: { key: { in: TROUBLESHOOT_KEYS }, isEnabled: true }, select: { key: true, name: true, description: true, risk: true, requiresConfirmation: true, timeoutSec: true } }),
    prisma.commandExecution.findMany({
      where: { deviceId: id, template: { key: { in: TROUBLESHOOT_KEYS } } },
      orderBy: { createdAt: "desc" },
      take: 60,
      select: { id: true, status: true, stdout: true, stderr: true, createdAt: true, completedAt: true, template: { select: { key: true } }, requestedBy: { select: { name: true } } },
    }),
    prisma.alert.findMany({ where: { deviceId: id, status: { not: "RESOLVED" } }, select: { type: true, title: true } }),
  ]);
  const latest = new Map<string, (typeof runs)[number]>();
  for (const r of runs) if (!latest.has(r.template.key)) latest.set(r.template.key, r);
  const suggested = new Map<string, string>();
  for (const a of openAlerts) for (const k of FIXES_FOR_ALERT[a.type] ?? []) if (!suggested.has(k)) suggested.set(k, a.title);
  const ordered = TROUBLESHOOT_KEYS.map((k) => templates.find((t) => t.key === k)).filter((t): t is (typeof templates)[number] => !!t).sort((a, b) => Number(suggested.has(b.key)) - Number(suggested.has(a.key)));
  const anyRunning = runs.some((r) => ["QUEUED", "DISPATCHED", "RUNNING"].includes(r.status));
  return (
    <div className="space-y-3">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Diagnose, fix, verify</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Each fix checks the problem, makes the change, then checks again. A fix only shows as fixed when the checks afterwards pass. Long ones run in the background.
            </p>
          </div>
          {anyRunning && <AutoRefresh seconds={10} generatedAt={new Date().toISOString()} />}
        </CardHeader>
      </Card>
      {ordered.map((t) => {
        const run = latest.get(t.key);
        const pending = run && ["QUEUED", "DISPATCHED", "RUNNING"].includes(run.status);
        const res = run && run.status === "SUCCEEDED" ? parseFixResult(run.stdout) : null;
        const allowed = canRun && (t.risk !== "DESTRUCTIVE" || canDestructive);
        return (
          <Card key={t.key}>
            <div className="flex flex-wrap items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">{t.name}</span>
                  {suggested.has(t.key) && <Badge tone="warn">Suggested for: {suggested.get(t.key)}</Badge>}
                  {t.risk === "READ_ONLY" ? <Badge>Changes nothing</Badge> : null}
                  {t.timeoutSec >= 300 && <Badge>Runs in the background</Badge>}
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">{t.description}</p>
              </div>
              {allowed && <FixButton deviceId={id} templateKey={t.key} name={t.name} confirmText={t.requiresConfirmation ? t.description : undefined} label={run ? "Run again" : "Run"} />}
            </div>
            {run && (
              <div className="border-t px-4 py-3 text-sm">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {pending ? (
                    <Badge tone="info">{run.status === "QUEUED" ? "Waiting for the PC" : "Running"}</Badge>
                  ) : res ? (
                    <Badge tone={RESULT_TEXT[res.result].tone}>{RESULT_TEXT[res.result].label}</Badge>
                  ) : (
                    <Badge tone={run.status === "SUCCEEDED" ? "ok" : "crit"}>{run.status === "SUCCEEDED" ? "Done" : enumLabel(run.status)}</Badge>
                  )}
                  <span>
                    {run.requestedBy.name}, {relativeTime(run.completedAt ?? run.createdAt)}
                  </span>
                </div>
                {res?.summary && <p>{res.summary}</p>}
                {!res && !pending && run.status !== "SUCCEEDED" && <p className="text-xs text-crit">{(run.stderr ?? "").split(/\r?\n/).find((l) => l.trim()) ?? "It didn't finish."}</p>}
                {res && res.checks.length > 0 && (
                  <table className="mt-2 w-full max-w-xl text-xs">
                    <thead>
                      <tr className="text-left text-muted-foreground">
                        <th className="py-1 font-medium">Check</th>
                        <th className="py-1 font-medium">Before</th>
                        <th className="py-1 font-medium">After</th>
                        <th className="py-1 font-medium">Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {res.checks.map((c) => (
                        <tr key={c.name} className="border-t">
                          <td className="py-1 pr-3">{c.name}</td>
                          <td className="py-1 pr-3 tabular">{showValue(c.before)}</td>
                          <td className="py-1 pr-3 tabular">{showValue(c.after)}</td>
                          <td className="py-1">{c.ok === null ? "-" : c.ok ? <span className="text-ok">Pass</span> : <span className="text-crit">Fail</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {res && Array.isArray(res.extra.folders) && (
                  <ul className="mt-2 space-y-0.5 text-xs">
                    {(res.extra.folders as { path: string; gb: number }[]).slice(0, 10).map((f) => (
                      <li key={f.path} className="flex justify-between gap-4 font-mono">
                        <span className="truncate">{f.path}</span>
                        <span className="shrink-0">{f.gb} GB</span>
                      </li>
                    ))}
                  </ul>
                )}
                {res && Array.isArray(res.extra.groups) && (
                  <ul className="mt-2 space-y-1 text-xs">
                    {(res.extra.groups as { log: string; source: string; eventId: number; count: number; example: string }[]).slice(0, 10).map((g) => (
                      <li key={`${g.log}-${g.source}-${g.eventId}`}>
                        <span className="font-medium">
                          {g.source} {g.eventId}
                        </span>{" "}
                        <span className="text-muted-foreground">
                          ({g.log}, {g.count}x)
                        </span>
                        : {g.example}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

async function UpdatesSection({ id, scannedAt, canRun }: { id: string; scannedAt: Date | null; canRun: boolean }) {
  const [updates, jobs] = await Promise.all([
    prisma.deviceUpdate.findMany({ where: { deviceId: id }, orderBy: [{ isSecurity: "desc" }, { title: "asc" }] }),
    prisma.commandExecution.findMany({
      where: { deviceId: id, template: { key: { in: ["scan-windows-updates", "install-windows-updates"] } } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, status: true, createdAt: true, completedAt: true, stdout: true, stderr: true, template: { select: { key: true } } },
    }),
  ]);
  const running = jobs.find((j) => ["QUEUED", "DISPATCHED", "RUNNING"].includes(j.status));
  const lastInstall = jobs.find((j) => j.template.key === "install-windows-updates" && !["QUEUED", "DISPATCHED", "RUNNING"].includes(j.status));
  const result = lastInstall ? parseInstallResult(lastInstall.stdout) : null;
  const security = updates.filter((u) => u.isSecurity).length;
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Windows updates</CardTitle>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {scannedAt ? `Last checked ${relativeTime(scannedAt)}. ${updates.length} missing, ${security} of them security.` : "Not checked yet."}
            {running ? ` ${running.template.key === "scan-windows-updates" ? "Checking" : "Installing"} now (started ${relativeTime(running.createdAt)}).` : ""}
          </p>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {canRun && <DeviceUpdateButtons deviceId={id} hasSecurity={security > 0} />}
        {lastInstall && (
          <div className="rounded-md border px-3 py-2 text-sm">
            <span className="font-medium">Last install {relativeTime(lastInstall.completedAt ?? lastInstall.createdAt)}: </span>
            {result
              ? `${result.installed.length} installed${result.failed.length ? `, ${result.failed.length} failed` : ""}${result.message ? ` (${result.message})` : ""}${result.restartScheduled ? ". Restart scheduled" : result.rebootRequired ? ". Restart needed" : ""}.`
              : lastInstall.status === "SUCCEEDED"
                ? "Finished."
                : `${enumLabel(lastInstall.status)}. ${lastInstall.stderr?.split("\n")[0] ?? ""}`}
          </div>
        )}
      </CardContent>
      {updates.length > 0 && (
        <Table>
          <thead>
            <tr>
              <Th>Update</Th>
              <Th>KB</Th>
              <Th>Type</Th>
              <Th>Severity</Th>
              <Th>Size</Th>
            </tr>
          </thead>
          <tbody>
            {updates.map((u) => (
              <tr key={u.id}>
                <Td className="max-w-[520px]">{u.title}</Td>
                <Td className="font-mono text-xs">{u.kb ?? "-"}</Td>
                <Td className="text-xs">{u.category ?? "-"}</Td>
                <Td>{u.severity ? <Badge tone={u.severity === "Critical" ? "crit" : u.severity === "Important" ? "warn" : "neutral"}>{u.severity}</Badge> : <span className="text-muted-foreground">-</span>}</Td>
                <Td className="tabular text-xs">{u.sizeBytes ? formatBytes(Number(u.sizeBytes)) : "-"}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

const CHANGE_CATEGORIES = ["SOFTWARE", "SERVICE", "SYSTEM", "SECURITY", "NETWORK"] as const;

async function ChangesTab({ id, category, before, canExport }: { id: string; category?: string; before?: string; canExport: boolean }) {
  const cat = CHANGE_CATEGORIES.find((c) => c === category);
  const beforeDate = before && !Number.isNaN(Date.parse(before)) ? new Date(before) : undefined;
  const windowStart = beforeDate ? new Date(beforeDate.getTime() - LOOKBACK_HOURS * 3_600_000) : undefined;
  const rows = await prisma.deviceChange.findMany({
    where: {
      deviceId: id,
      ...(cat ? { category: cat } : {}),
      ...(beforeDate ? { detectedAt: { gte: windowStart, lte: new Date(beforeDate.getTime() + 60_000) } } : {}),
    },
    orderBy: { detectedAt: "desc" },
    take: 500,
  });
  const link = (patch: { category?: string; before?: string }) => {
    const p = new URLSearchParams({ tab: "changes" });
    const next = { category: cat as string | undefined, before, ...patch };
    if (next.category) p.set("category", next.category);
    if (next.before) p.set("before", next.before);
    return `/devices/${id}?${p}`;
  };
  const days = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = r.detectedAt.toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    days.set(k, [...(days.get(k) ?? []), r]);
  }
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>What changed on this PC</CardTitle>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Software, services, Windows version, security settings and network changes, compared every check-in. Kept for 180 days.
          </p>
        </div>
        {canExport && (
          <Button asChild variant="secondary" size="sm">
            <a href={`/api/export/changes?device=${id}`}>
              <Download /> Export CSV
            </a>
          </Button>
        )}
      </CardHeader>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
        <div className="flex flex-wrap rounded-md border bg-surface p-0.5 text-sm">
          {[undefined, ...CHANGE_CATEGORIES].map((c) => (
            <Link key={c ?? "all"} href={link({ category: c })} className={cn("rounded px-3 py-1", cat === c ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground")}>
              {c ? CATEGORY_LABEL[c] : "All"}
            </Link>
          ))}
        </div>
        {beforeDate && (
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            Showing the {LOOKBACK_HOURS} hours before {formatDateTime(beforeDate)}
            <Link href={link({ before: undefined })} className="text-primary underline underline-offset-2">
              Show everything
            </Link>
          </span>
        )}
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={<History />} title={beforeDate ? "Nothing changed in that window" : "No changes recorded yet"}>
          {beforeDate ? undefined : "SentinelOS compares each report with the last one. Changes appear here after the agent's second full report, about an hour after install."}
        </EmptyState>
      ) : (
        <div className="divide-y">
          {[...days].map(([day, items]) => (
            <div key={day} className="px-4 py-3">
              <div className="mb-2 text-xs font-medium text-muted-foreground">{day}</div>
              <ul className="space-y-1.5">
                {items.map((c) => (
                  <li key={c.id} className="flex items-center gap-2.5 text-sm">
                    <CategoryIcon category={c.category} />
                    <span className="min-w-0 flex-1">{describeChange(c)}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{c.detectedAt.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" })}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

async function ActivityTab({ id }: { id: string }) {
  const logs = await prisma.auditLog.findMany({ where: { deviceId: id }, orderBy: { occurredAt: "desc" }, take: 100 });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Administrative activity on this device</CardTitle>
      </CardHeader>
      {!logs.length ? (
        <EmptyState title="No administrative actions recorded" />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Time</Th>
              <Th>Administrator</Th>
              <Th>Action</Th>
              <Th>Result</Th>
              <Th>Details</Th>
            </tr>
          </thead>
          <tbody>
            {logs.map((l) => (
              <tr key={String(l.id)}>
                <Td className="text-muted-foreground">{formatDateTime(l.occurredAt)}</Td>
                <Td>{l.actorEmail ?? "system"}</Td>
                <Td className="text-[13px]">{actionLabel(l.action)}</Td>
                <Td>
                  <Badge tone={l.success ? "ok" : "crit"}>{l.success ? "success" : "failed"}</Badge>
                </Td>
                <Td className="max-w-[420px] truncate text-xs text-muted-foreground" title={detailsText(l.details) || undefined}>{detailsText(l.details) || "-"}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

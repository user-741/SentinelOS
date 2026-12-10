import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { enumLabel, relativeTime } from "@/lib/format";
import { effectiveStatus } from "@/lib/device-status";
import { postureSummary, type PostureReport } from "@/lib/posture";
import { describeChange } from "@/lib/changes";
import { directoryPcs, recentAccountChecks } from "@/lib/queries/directory";
import { Badge, Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/status";
import { CategoryIcon } from "@/components/change-list";
import { AccountCheck } from "@/components/account-check";
import { AutoRefresh } from "@/components/auto-refresh";
import { CheckAccountForm } from "@/app/(app)/directory/check-form";
import { NewTicketButton } from "@/app/(app)/tickets/ticket-forms";
import { PortalAccess } from "./portal-access";
import { CloudAccountCheck } from "@/components/cloud-account-check";
import { getM365 } from "@/lib/m365";

export const metadata = { title: "Employee" };

/** Employee 360: one person's devices, account, tickets, alerts and recent changes together. */
export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  const e = await prisma.employee.findUnique({
    where: { id },
    include: { devices: { orderBy: { hostname: "asc" }, select: { id: true, hostname: true, status: true, lastSeenAt: true, maintenanceMode: true, heartbeatIntervalSec: true, posture: true, osName: true, model: true } } },
  });
  if (!e) notFound();
  const deviceIds = e.devices.map((d) => d.id);
  const canTech = can(user.role, "commands:execute");
  const [tickets, alerts, changes, pcs, checks, allDevices, users] = await Promise.all([
    prisma.ticket.findMany({
      where: { OR: [{ requesterId: id }, ...(deviceIds.length ? [{ deviceId: { in: deviceIds } }] : [])] },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, number: true, title: true, status: true, priority: true, createdAt: true },
    }),
    deviceIds.length ? prisma.alert.findMany({ where: { deviceId: { in: deviceIds }, status: { not: "RESOLVED" } }, orderBy: { detectedAt: "desc" }, take: 20, include: { device: { select: { hostname: true } } } }) : [],
    deviceIds.length ? prisma.deviceChange.findMany({ where: { deviceId: { in: deviceIds } }, orderBy: { detectedAt: "desc" }, take: 10, include: { device: { select: { id: true, hostname: true } } } }) : [],
    canTech && e.adUsername ? directoryPcs() : [],
    canTech && e.adUsername ? recentAccountChecks(e.adUsername, 1) : [],
    can(user.role, "tickets:manage") ? prisma.device.findMany({ orderBy: { hostname: "asc" }, select: { id: true, hostname: true } }) : [],
    can(user.role, "tickets:manage") ? prisma.user.findMany({ where: { isActive: true, role: { name: { in: ["ADMIN", "TECHNICIAN"] } } }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
  ]);
  const m365 = canTech ? await getM365() : null;
  const [account, invite] = await Promise.all([
    prisma.user.findUnique({ where: { employeeId: e.id }, select: { isActive: true } }),
    prisma.portalInvite.findFirst({ where: { employeeId: e.id, usedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } }),
  ]);
  const portalState = account?.isActive ? "active" : invite ? "invited" : account ? "off" : "none";
  const pending = checks.some((c) => [c.check, ...c.followUps].some((x) => ["QUEUED", "DISPATCHED", "RUNNING"].includes(x.status)));

  return (
    <div className="mx-auto max-w-[1300px] space-y-4">
      <Link href="/employees" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-3.5" /> All employees
      </Link>
      <PageHeader
        title={e.name}
        description={`${e.jobTitle}, ${e.department} · ${e.email}${e.adUsername ? ` · signs in as ${e.adUsername}` : ""}${e.isActive ? "" : " · no longer active"}`}
        actions={
          <div className="flex gap-2">
            {pending && <AutoRefresh seconds={5} generatedAt={new Date().toISOString()} />}
            {can(user.role, "tickets:manage") && <NewTicketButton devices={allDevices} users={users} employees={[{ id: e.id, name: e.name }]} requesterId={e.id} deviceId={e.devices[0]?.id} />}
          </div>
        }
      />
      <div className="grid gap-3 xl:grid-cols-3">
        <div className="space-y-3 xl:col-span-2">
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Devices</CardTitle>
            </CardHeader>
            {e.devices.length === 0 ? (
              <EmptyState title="No devices assigned">Assign a device to {e.name} from the device&apos;s Manage panel.</EmptyState>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Device</Th>
                    <Th>Status</Th>
                    <Th>Security</Th>
                    <Th>Open alerts</Th>
                    <Th>Last seen</Th>
                  </tr>
                </thead>
                <tbody>
                  {e.devices.map((d) => {
                    const sec = postureSummary(d.posture as PostureReport | null);
                    const n = alerts.filter((a) => a.deviceId === d.id).length;
                    return (
                      <tr key={d.id}>
                        <Td>
                          <Link href={`/devices/${d.id}`} className="font-medium hover:text-primary">
                            {d.hostname}
                          </Link>
                          <div className="text-xs text-muted-foreground">{[d.model, d.osName].filter(Boolean).join(" · ")}</div>
                        </Td>
                        <Td>
                          <StatusBadge status={effectiveStatus({ ...d, latest: null })} />
                        </Td>
                        <Td>{sec === "unknown" ? <span className="text-muted-foreground">-</span> : <Badge tone={sec === "compliant" ? "ok" : "crit"}>{sec === "compliant" ? "Compliant" : "At risk"}</Badge>}</Td>
                        <Td>{n ? <Badge tone="warn">{n}</Badge> : <span className="text-muted-foreground">0</span>}</Td>
                        <Td className="text-muted-foreground">{d.lastSeenAt ? relativeTime(d.lastSeenAt) : "Never"}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>

          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Tickets</CardTitle>
            </CardHeader>
            {tickets.length === 0 ? (
              <p className="px-4 pb-4 text-sm text-muted-foreground">No tickets for {e.name} or their devices.</p>
            ) : (
              <ul className="divide-y">
                {tickets.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                    <Link href={`/tickets/${t.id}`} className="font-medium hover:text-primary">
                      #{t.number} {t.title}
                    </Link>
                    <Badge tone={t.status === "RESOLVED" || t.status === "CLOSED" ? "ok" : "info"}>{enumLabel(t.status)}</Badge>
                    <span className="ml-auto text-xs text-muted-foreground">{relativeTime(t.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Recent changes on their devices</CardTitle>
            </CardHeader>
            {changes.length === 0 ? (
              <p className="px-4 pb-4 text-sm text-muted-foreground">Nothing recorded.</p>
            ) : (
              <ul className="divide-y">
                {changes.map((c) => (
                  <li key={c.id} className="flex items-center gap-2.5 px-4 py-2 text-sm">
                    <CategoryIcon category={c.category} />
                    <span className="min-w-0 flex-1 truncate">{describeChange(c)}</span>
                    <Link href={`/devices/${c.device.id}?tab=changes`} className="text-xs text-muted-foreground hover:text-primary">
                      {c.device.hostname}
                    </Link>
                    <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(c.detectedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-3">
          <Card>
            <CardHeader>
              <CardTitle>Windows account</CardTitle>
            </CardHeader>
            {!e.adUsername ? (
              <CardContent className="text-sm text-muted-foreground">Add their Windows sign-in name (Edit on the Employees page) to check their Active Directory account here.</CardContent>
            ) : !canTech ? (
              <CardContent className="text-sm text-muted-foreground">Signs in as {e.adUsername}.</CardContent>
            ) : pcs.length === 0 ? (
              <CardContent className="text-sm text-muted-foreground">
                Signs in as <span className="font-mono">{e.adUsername}</span>. To check the account, install the agent on a domain controller or a PC with the Active Directory tools. See{" "}
                <Link href="/directory" className="text-primary underline underline-offset-2">Directory</Link>.
              </CardContent>
            ) : (
              <>
                <CardContent>
                  <CheckAccountForm pcs={pcs} defaultUsername={e.adUsername} />
                </CardContent>
                {checks[0] && (
                  <div className="border-t">
                    <AccountCheck run={checks[0].check} followUps={checks[0].followUps} canAct={canTech} canDisable={can(user.role, "commands:destructive")} />
                  </div>
                )}
              </>
            )}
          </Card>
          {m365 && (
            <Card>
              <CardHeader>
                <CardTitle>Microsoft 365 account</CardTitle>
              </CardHeader>
              <CardContent>
                <CloudAccountCheck defaultUpn={e.email} canBlock={can(user.role, "commands:destructive")} />
              </CardContent>
            </Card>
          )}
          {can(user.role, "employees:manage") && e.isActive && (
            <Card>
              <CardHeader>
                <CardTitle>Staff portal</CardTitle>
              </CardHeader>
              <CardContent>
                <PortalAccess employeeId={e.id} name={e.name} state={portalState} />
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Open alerts</CardTitle>
            </CardHeader>
            {alerts.length === 0 ? (
              <p className="px-4 pb-4 text-sm text-muted-foreground">None.</p>
            ) : (
              <ul className="divide-y">
                {alerts.map((a) => (
                  <li key={a.id} className="px-4 py-2 text-sm">
                    <Badge tone={a.severity === "CRITICAL" ? "crit" : "warn"}>{enumLabel(a.severity)}</Badge> {a.title}
                    <div className="text-xs text-muted-foreground">{relativeTime(a.detectedAt)}</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

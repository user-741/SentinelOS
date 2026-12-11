import Link from "next/link";
import { INTERNAL_TEMPLATES } from "@/lib/jobs";
import { redirect } from "next/navigation";
import { Workflow } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { formatDateTime, relativeTime } from "@/lib/format";
import { describeSchedule, scheduleOf } from "@/lib/schedule";
import { ALERT_LABEL, RECIPES, SERVICE_PLACEHOLDER, type Step } from "@/lib/automation-rules";
import { Badge, Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { WorkflowForm, WorkflowRowActions } from "./automation-client";

export const metadata = { title: "Automation" };


export default async function AutomationPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "automation:view")) redirect("/");
  const canManage = can(user.role, "automation:manage");
  const [workflows, templates, groups, devices] = await Promise.all([
    prisma.automationWorkflow.findMany({
      orderBy: { createdAt: "asc" },
      include: { createdBy: { select: { name: true } }, runs: { orderBy: { startedAt: "desc" }, take: 1, select: { status: true, startedAt: true, deviceCount: true, note: true } }, _count: { select: { runs: true } } },
    }),
    prisma.commandTemplate.findMany({ where: { isEnabled: true, key: { notIn: INTERNAL_TEMPLATES } }, orderBy: [{ risk: "asc" }, { name: "asc" }], select: { key: true, name: true, description: true, parameters: true, risk: true } }),
    prisma.deviceGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.device.findMany({ where: { credential: { revokedAt: null } }, orderBy: { hostname: "asc" }, select: { id: true, hostname: true } }),
  ]);
  const tName = new Map(templates.map((t) => [t.key, t.name]));
  const gName = new Map(groups.map((g) => [g.id, g.name]));
  const target = (w: (typeof workflows)[number]) =>
    w.targetKind === "GROUP" ? `Group: ${gName.get(w.targetGroupId ?? "") ?? "deleted group"}` : w.targetKind === "TAG" ? `Tag: ${w.targetTag}` : w.targetKind === "DEVICES" ? `${w.targetDeviceIds.length} chosen PCs` : "All PCs";
  const when = (w: (typeof workflows)[number]) => {
    if (w.trigger === "ALERT") return `When "${ALERT_LABEL[w.alertType ?? ""] ?? w.alertType}" opens${w.createTicket ? " (opens a ticket)" : ""}`;
    const s = scheduleOf(w);
    return s ? describeSchedule(s) : "Not scheduled";
  };
  const what = (w: (typeof workflows)[number]) => {
    const step = (w.steps as Step[])[0];
    if (!step) return "-";
    const params = Object.entries(step.parameters ?? {}).map(([k, v]) => `${k}: ${v === SERVICE_PLACEHOLDER ? "the service that stopped" : v}`);
    return `${tName.get(step.templateKey) ?? step.templateKey}${params.length ? ` (${params.join(", ")})` : ""}`;
  };

  return (
    <div className="mx-auto max-w-[1300px] space-y-4">
      <PageHeader
        title="Automation"
        description="Run an approved command automatically: on a schedule, or on a PC when an alert opens there. Every run is recorded, and each command appears in the PC's Commands tab and the audit log."
        actions={
          canManage ? (
            <WorkflowForm
              templates={templates.map((t) => ({ ...t, parameters: t.parameters as never }))}
              groups={groups}
              devices={devices}
              recipes={RECIPES.map((r) => ({ ...r }))}
            />
          ) : undefined
        }
      />
      <Card>
        {workflows.length === 0 ? (
          <EmptyState icon={<Workflow />} title="No automations yet">
            {canManage ? "Choose New automation, or start from one of the ready-made ones it offers." : "Ask an administrator to set some up."}
          </EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Automation</Th>
                <Th>When</Th>
                <Th>Does</Th>
                <Th>PCs</Th>
                <Th>Last run</Th>
                <Th>Next run</Th>
                {canManage && <Th className="text-right">Actions</Th>}
              </tr>
            </thead>
            <tbody>
              {workflows.map((w) => {
                const last = w.runs[0];
                return (
                  <tr key={w.id} className={w.isEnabled ? undefined : "opacity-60"}>
                    <Td>
                      <Link href={`/automation/${w.id}`} className="font-medium hover:text-primary">
                        {w.name}
                      </Link>
                      {!w.isEnabled && (
                        <Badge className="ml-2" tone="neutral">
                          Off
                        </Badge>
                      )}
                      {w.description && <div className="max-w-[260px] text-xs text-muted-foreground">{w.description}</div>}
                    </Td>
                    <Td className="text-sm">{when(w)}</Td>
                    <Td className="max-w-[260px] text-sm">{what(w)}</Td>
                    <Td className="text-sm text-muted-foreground">{target(w)}</Td>
                    <Td className="text-xs">
                      {last ? (
                        <span title={formatDateTime(last.startedAt)}>
                          <Badge tone={last.status === "SUCCEEDED" ? "ok" : last.status === "FAILED" ? "crit" : "info"}>
                            {last.status === "SUCCEEDED" ? "Done" : last.status === "FAILED" ? "Problems" : "Running"}
                          </Badge>{" "}
                          {relativeTime(last.startedAt)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Never</span>
                      )}
                    </Td>
                    <Td className="text-xs text-muted-foreground" title={formatDateTime(w.nextRunAt)}>
                      {w.trigger === "SCHEDULE" && w.isEnabled && w.nextRunAt ? formatDateTime(w.nextRunAt) : w.trigger === "ALERT" ? "On alert" : "-"}
                    </Td>
                    {canManage && (
                      <Td className="text-right">
                        <WorkflowRowActions id={w.id} name={w.name} isEnabled={w.isEnabled} canRunNow={w.trigger === "SCHEDULE"} />
                      </Td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>How automations stay safe</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm text-muted-foreground">
          <p>Automations can only run commands from the approved list, with the settings chosen when the automation was created. Only administrators can create them.</p>
          <p>Alert automations run once per PC per alert, and not again on the same PC within the waiting time you set. Long commands run in the background on the PC.</p>
          <p>Times are in this computer&apos;s time zone. A PC that&apos;s off when a scheduled run starts does it when it next checks in, within 24 hours.</p>
        </CardContent>
      </Card>
    </div>
  );
}

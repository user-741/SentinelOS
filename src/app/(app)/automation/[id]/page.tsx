import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { formatDateTime, relativeTime } from "@/lib/format";
import { countStatuses, statusText, statusTone } from "@/lib/execution-counts";
import { describeSchedule, scheduleOf } from "@/lib/schedule";
import { ALERT_LABEL } from "@/lib/automation-rules";
import { Badge, Card, CardHeader, CardTitle, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";

export const metadata = { title: "Automation history" };

export default async function AutomationDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "automation:view")) redirect("/");
  const { id } = await params;
  const w = await prisma.automationWorkflow.findUnique({
    where: { id },
    include: {
      createdBy: { select: { name: true } },
      runs: { orderBy: { startedAt: "desc" }, take: 50, include: { executions: { include: { device: { select: { id: true, hostname: true } } }, orderBy: { createdAt: "asc" } } } },
    },
  });
  if (!w) notFound();
  const s = scheduleOf(w);
  const when = w.trigger === "ALERT" ? `When "${ALERT_LABEL[w.alertType ?? ""] ?? w.alertType}" opens on a PC` : s ? describeSchedule(s) : "Not scheduled";
  return (
    <div className="mx-auto max-w-[1300px]">
      <Link href="/automation" className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-3.5" /> All automations
      </Link>
      <PageHeader title={w.name} description={`${when}${w.createTicket ? ", and opens a ticket" : ""}. Created by ${w.createdBy.name} ${relativeTime(w.createdAt)}.${w.isEnabled ? "" : " Turned off."}`} />
      <Card>
        <CardHeader>
          <CardTitle>Runs</CardTitle>
          <span className="text-xs text-muted-foreground">Last 50</span>
        </CardHeader>
        {w.runs.length === 0 ? (
          <EmptyState title="It hasn't run yet" />
        ) : (
          <div className="divide-y">
            {w.runs.map((r) => {
              const c = countStatuses(r.executions.map((e) => e.status));
              return (
                <details key={r.id} className="group px-4 py-3">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 text-sm">
                    <span className="font-medium" title={formatDateTime(r.startedAt)}>
                      {formatDateTime(r.startedAt)}
                    </span>
                    <Badge>{r.trigger === "ALERT" ? "Alert" : r.trigger === "MANUAL" ? "Run now" : "Schedule"}</Badge>
                    <span className="text-muted-foreground">
                      {r.note ? r.note : `${c.total} PC${c.total === 1 ? "" : "s"}: ${c.succeeded} done, ${c.failed} failed, ${c.pending} waiting`}
                    </span>
                    <span className="ml-auto text-xs text-primary group-open:hidden">Show PCs</span>
                  </summary>
                  {r.executions.length > 0 && (
                    <div className="mt-2">
                      <Table>
                        <thead>
                          <tr>
                            <Th>PC</Th>
                            <Th>Status</Th>
                            <Th>Finished</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {r.executions.map((e) => (
                            <tr key={e.id}>
                              <Td>
                                <Link href={`/devices/${e.device.id}?tab=commands`} className="hover:text-primary">
                                  {e.device.hostname}
                                </Link>
                              </Td>
                              <Td>
                                <Badge tone={statusTone(e.status)}>{statusText(e.status)}</Badge>
                              </Td>
                              <Td className="text-muted-foreground">{e.completedAt ? relativeTime(e.completedAt) : "-"}</Td>
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </div>
                  )}
                </details>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

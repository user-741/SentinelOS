import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { formatDateTime, enumLabel, relativeTime } from "@/lib/format";
import { slaState, SLA_TEXT, type SlaState } from "@/lib/sla";
import { AskAi } from "@/components/ask-ai";
import { getAi } from "@/lib/ai";
import { idSchema } from "@/lib/validation";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";
import { CommentBox, TicketControls } from "../ticket-forms";

export const metadata = { title: "Ticket" };
const TONE = { LOW: "neutral", MEDIUM: "info", HIGH: "warn", CRITICAL: "crit" } as const;

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "tickets:view")) redirect("/");
  const parsed = idSchema.safeParse((await params).id);
  if (!parsed.success) notFound();
  const t = await prisma.ticket.findUnique({
    where: { id: parsed.data },
    include: {
      device: { select: { id: true, hostname: true } },
      assignee: { select: { name: true } },
      createdBy: { select: { name: true } },
      requester: { select: { id: true, name: true, email: true } },
      comments: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } }, requester: { select: { name: true } } } },
      alerts: { select: { id: true, title: true, status: true } },
    },
  });
  if (!t) notFound();
  const users = await prisma.user.findMany({ where: { isActive: true, role: { name: { in: ["ADMIN", "TECHNICIAN"] } } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const manage = can(user.role, "tickets:manage");
  const employees = manage ? await prisma.employee.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];
  const sla = slaState(t);
  const aiOn = manage && !!(await getAi())?.enabled;
  const SOURCE: Record<string, string> = { CONSOLE: "", PORTAL: "from the staff portal", EMAIL: "by email", ALERT: "from an alert", AUTOMATION: "by an automation" };

  return (
    <div className="mx-auto max-w-[1200px]">
      <Link href="/tickets" className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-3.5" /> All tickets
      </Link>
      <div className="mb-5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight">
            <span className="text-muted-foreground">#{t.number}</span> {t.title}
          </h1>
          <Badge tone={TONE[t.priority]}>{enumLabel(t.priority)}</Badge>
          <Badge>{enumLabel(t.status)}</Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {t.requester ? (
            <>
              For{" "}
              <Link href={`/employees/${t.requester.id}`} className="text-primary underline underline-offset-2">
                {t.requester.name}
              </Link>{" "}
              ·{" "}
            </>
          ) : null}
          Opened {SOURCE[t.source] ? `${SOURCE[t.source]} ` : t.createdBy ? `by ${t.createdBy.name} ` : ""}
          {formatDateTime(t.createdAt)}
          {t.device && (
            <>
              {" "}
              · device{" "}
              <Link href={`/devices/${t.device.id}`} className="text-primary underline underline-offset-2">
                {t.device.hostname}
              </Link>
            </>
          )}
        </p>
      </div>
      <div className="grid gap-3 lg:grid-cols-[1fr_300px]">
        <div className="space-y-3">
          <Card>
            <CardContent>
              <p className="whitespace-pre-wrap text-sm">{t.description}</p>
              {t.resolution && (
                <div className="mt-4 rounded-md border border-ok/30 bg-ok/5 p-3 text-sm">
                  <div className="mb-1 text-xs font-medium text-ok">Resolution</div>
                  <p className="whitespace-pre-wrap">{t.resolution}</p>
                </div>
              )}
              {t.alerts.length > 0 && (
                <div className="mt-4 text-xs text-muted-foreground">
                  Linked alerts:{" "}
                  {t.alerts.map((a) => (
                    <span key={a.id} className="mr-2">
                      {a.title} ({enumLabel(a.status)})
                    </span>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Notes and history</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {t.comments.length === 0 && <p className="text-sm text-muted-foreground">No notes yet.</p>}
              {t.comments.map((c) => (
                <div key={c.id} className={c.isInternal ? "border-l-2 border-border pl-3" : "border-l-2 border-primary pl-3"}>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <span>
                      {c.author?.name ?? c.requester?.name ?? "Requester"} · {formatDateTime(c.createdAt)}
                    </span>
                    {c.requesterId ? <Badge tone="info">From the requester{c.viaEmail ? " by email" : ""}</Badge> : !c.isInternal ? <Badge tone="info">Sent to the requester</Badge> : null}
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap text-sm">{c.body}</p>
                </div>
              ))}
              {aiOn && t.requester && t.status !== "CLOSED" && <AskAi kind="ticket" id={t.id} />}
              {manage && <CommentBox ticketId={t.id} requesterName={t.requester?.name ?? null} />}
            </CardContent>
          </Card>
        </div>
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            {manage ? (
              <TicketControls ticket={{ id: t.id, status: t.status, priority: t.priority, assigneeId: t.assigneeId, resolution: t.resolution, requesterId: t.requesterId }} users={users} employees={employees} />
            ) : (
              <dl className="space-y-2 text-sm">
                <div>
                  <dt className="text-muted-foreground">Assignee</dt>
                  <dd>{t.assignee?.name ?? "Unassigned"}</dd>
                </div>
              </dl>
            )}
            {(sla.response !== "none" || sla.resolve !== "none") && (
              <div className="mt-4 space-y-2 border-t pt-3 text-sm">
                <SlaLine label="First response" state={sla.response} due={t.firstResponseAt ? null : t.responseDueAt} done={t.firstResponseAt} />
                <SlaLine label="Resolve" state={sla.resolve} due={t.resolvedAt ? null : t.resolveDueAt} done={t.resolvedAt} />
              </div>
            )}
            <div className="mt-4 space-y-1 border-t pt-3 text-xs text-muted-foreground">
              <div>Updated {formatDateTime(t.updatedAt)}</div>
              {t.resolvedAt && <div>Resolved {formatDateTime(t.resolvedAt)}</div>}
              {t.closedAt && <div>Closed {formatDateTime(t.closedAt)}</div>}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

const SLA_TONE: Record<SlaState, "ok" | "crit" | "warn" | "info" | "neutral"> = { none: "neutral", met: "ok", missed: "crit", paused: "neutral", on_track: "info", due_soon: "warn", overdue: "crit" };

function SlaLine({ label, state, due, done }: { label: string; state: SlaState; due: Date | null; done: Date | null }) {
  if (state === "none") return null;
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">{label}</span>
        <Badge tone={SLA_TONE[state]}>{state === "paused" ? "Paused" : SLA_TEXT[state]}</Badge>
      </div>
      <div className="text-xs text-muted-foreground">
        {done ? `Done ${formatDateTime(done)}` : state === "paused" ? "Waiting on the requester, so the clock is stopped" : due ? `Due ${formatDateTime(due)} (${relativeTime(due)})` : ""}
      </div>
    </div>
  );
}

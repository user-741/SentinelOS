import Link from "next/link";
import { redirect } from "next/navigation";
import { Ticket } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { relativeTime, enumLabel } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { NewTicketButton } from "./ticket-forms";
import type { Prisma } from "@/generated/prisma/client";
import { cn } from "@/lib/utils";
import { slaState, type SlaState } from "@/lib/sla";

export const metadata = { title: "Tickets" };

const PRIORITY_TONE = { LOW: "neutral", MEDIUM: "info", HIGH: "warn", CRITICAL: "crit" } as const;
const OPEN = ["OPEN", "IN_PROGRESS", "WAITING", "ESCALATED"] as const;
const VIEWS = [
  ["open", "Open"],
  ["mine", "Assigned to me"],
  ["unassigned", "Unassigned"],
  ["overdue", "Overdue"],
  ["closed", "Resolved & closed"],
] as const;

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "tickets:view")) redirect("/");
  const sp = await searchParams;
  const view = VIEWS.find(([k]) => k === sp.view)?.[0] ?? "open";
  const q = (sp.q ?? "").slice(0, 100);
  const where: Prisma.TicketWhereInput = {};
  if (view === "open") where.status = { in: [...OPEN] };
  if (view === "mine") Object.assign(where, { status: { in: [...OPEN] }, assigneeId: user.id });
  if (view === "unassigned") Object.assign(where, { status: { in: [...OPEN] }, assigneeId: null });
  if (view === "closed") where.status = { in: ["RESOLVED", "CLOSED"] };
  if (view === "overdue") Object.assign(where, { status: { in: [...OPEN] }, slaPausedAt: null, OR: [{ resolveDueAt: { lt: new Date() } }, { firstResponseAt: null, responseDueAt: { lt: new Date() } }] });
  if (q) where.AND = [{ OR: [{ title: { contains: q, mode: "insensitive" } }, { description: { contains: q, mode: "insensitive" } }, ...(Number.isInteger(+q) ? [{ number: +q }] : [])] }];

  const [tickets, devices, users, employees] = await Promise.all([
    prisma.ticket.findMany({ where, orderBy: [{ priority: "desc" }, { updatedAt: "desc" }], take: 300, include: { device: { select: { id: true, hostname: true } }, assignee: { select: { name: true } }, requester: { select: { name: true } } } }),
    prisma.device.findMany({ orderBy: { hostname: "asc" }, select: { id: true, hostname: true } }),
    prisma.user.findMany({ where: { isActive: true, role: { name: { in: ["ADMIN", "TECHNICIAN"] } } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.employee.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader title="Tickets" description="Track support requests from start to finish." actions={can(user.role, "tickets:manage") ? <NewTicketButton devices={devices} users={users} employees={employees} /> : null} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border bg-surface p-0.5 text-sm">
          {VIEWS.map(([k, label]) => (
            <Link key={k} href={`/tickets${k === "open" ? "" : `?view=${k}`}`} className={cn("rounded px-3 py-1.5", view === k ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground")}>
              {label}
            </Link>
          ))}
        </div>
        <form className="ml-auto">
          {view !== "open" && <input type="hidden" name="view" value={view} />}
          <input name="q" defaultValue={q} placeholder="Search tickets or #number" className="h-8 w-64 rounded-md border border-input bg-surface px-2.5 text-[13px] placeholder:text-muted-foreground" />
        </form>
      </div>
      <Card>
        {tickets.length === 0 ? (
          <EmptyState icon={<Ticket />} title="No tickets here">
            Create a ticket for a support request, or use Create ticket on any alert.
          </EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>#</Th>
                <Th>Title</Th>
                <Th>Priority</Th>
                <Th>Status</Th>
                <Th>For</Th>
                <Th>Device</Th>
                <Th>Assignee</Th>
                <Th>Due</Th>
                <Th>Updated</Th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((t) => (
                <tr key={t.id} className="hover:bg-accent/40">
                  <Td className="tabular text-muted-foreground">{t.number}</Td>
                  <Td className="max-w-[420px] truncate">
                    <Link href={`/tickets/${t.id}`} className="font-medium hover:text-primary">
                      {t.title}
                    </Link>
                  </Td>
                  <Td>
                    <Badge tone={PRIORITY_TONE[t.priority]}>{enumLabel(t.priority)}</Badge>
                  </Td>
                  <Td>{enumLabel(t.status)}</Td>
                  <Td className={t.requester ? "" : "text-muted-foreground"}>{t.requester?.name ?? "-"}</Td>
                  <Td>{t.device ? <Link href={`/devices/${t.device.id}`} className="hover:text-primary">{t.device.hostname}</Link> : <span className="text-muted-foreground">-</span>}</Td>
                  <Td className={t.assignee ? "" : "text-muted-foreground"}>{t.assignee?.name ?? "Unassigned"}</Td>
                  <Td>
                    <DueCell t={t} />
                  </Td>
                  <Td className="text-muted-foreground">{relativeTime(t.updatedAt)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

const DUE_TONE: Partial<Record<SlaState, "crit" | "warn" | "ok" | "neutral">> = { overdue: "crit", missed: "crit", due_soon: "warn", met: "ok", paused: "neutral" };

/** The next SLA deadline: a reply if there hasn't been one, otherwise the fix. */
function DueCell({ t }: { t: Parameters<typeof slaState>[0] }) {
  const s = slaState(t);
  const which = t.firstResponseAt || s.response === "none" ? "resolve" : "response";
  const state = which === "resolve" ? s.resolve : s.response;
  const due = which === "resolve" ? t.resolveDueAt : t.responseDueAt;
  if (state === "none") return <span className="text-muted-foreground">-</span>;
  if (state === "met" || state === "missed") return <Badge tone={DUE_TONE[state]}>{state === "met" ? "Met" : "Missed"}</Badge>;
  if (state === "paused") return <span className="text-muted-foreground">Paused</span>;
  return (
    <span className="whitespace-nowrap">
      {state !== "on_track" ? <Badge tone={DUE_TONE[state]}>{state === "overdue" ? "Overdue" : "Due soon"}</Badge> : null}{" "}
      <span className="text-xs text-muted-foreground">
        {which === "response" ? "reply " : "fix "}
        {due ? relativeTime(due) : ""}
      </span>
    </span>
  );
}

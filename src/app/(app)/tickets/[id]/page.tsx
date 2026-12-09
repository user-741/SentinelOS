import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { formatDateTime } from "@/lib/format";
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
    include: { device: { select: { id: true, hostname: true } }, assignee: { select: { name: true } }, createdBy: { select: { name: true } }, comments: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } }, alerts: { select: { id: true, title: true, status: true } } },
  });
  if (!t) notFound();
  const users = await prisma.user.findMany({ where: { isActive: true, role: { name: { in: ["ADMIN", "TECHNICIAN"] } } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const manage = can(user.role, "tickets:manage");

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
          <Badge tone={TONE[t.priority]}>{t.priority.toLowerCase()}</Badge>
          <Badge>{t.status.replace("_", " ").toLowerCase()}</Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Opened by {t.createdBy.name} {formatDateTime(t.createdAt)}
          {t.device && (
            <>
              {" "}
              · device{" "}
              <Link href={`/devices/${t.device.id}`} className="text-primary hover:underline">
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
                      {a.title} ({a.status.toLowerCase()})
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
                <div key={c.id} className="border-l-2 border-border pl-3">
                  <div className="text-xs text-muted-foreground">
                    {c.author.name} · {formatDateTime(c.createdAt)}
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap text-sm">{c.body}</p>
                </div>
              ))}
              {manage && <CommentBox ticketId={t.id} />}
            </CardContent>
          </Card>
        </div>
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            {manage ? (
              <TicketControls ticket={{ id: t.id, status: t.status, priority: t.priority, assigneeId: t.assigneeId, resolution: t.resolution }} users={users} />
            ) : (
              <dl className="space-y-2 text-sm">
                <div>
                  <dt className="text-muted-foreground">Assignee</dt>
                  <dd>{t.assignee?.name ?? "Unassigned"}</dd>
                </div>
              </dl>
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

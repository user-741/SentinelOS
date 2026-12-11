import Link from "next/link";
import { actionLabel, detailsText } from "@/lib/audit-format";
import { redirect } from "next/navigation";
import { ScrollText } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { formatDateTime } from "@/lib/format";
import { Badge, Button, Card, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import type { Prisma } from "@/generated/prisma/client";

export const metadata = { title: "Audit Logs" };
const PAGE = 50;

type SP = Promise<{ action?: string; actor?: string; result?: string; page?: string }>;

export default async function AuditPage({ searchParams }: { searchParams: SP }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "audit:view")) redirect("/");
  const sp = await searchParams;
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const where: Prisma.AuditLogWhereInput = {};
  if (sp.action) where.action = { startsWith: sp.action.slice(0, 60) };
  if (sp.actor) where.actorEmail = { contains: sp.actor.slice(0, 254), mode: "insensitive" };
  if (sp.result === "success") where.success = true;
  if (sp.result === "failed") where.success = false;

  const [logs, total, actions] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { occurredAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE, include: { device: { select: { id: true, hostname: true } } } }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ distinct: ["action"], select: { action: true }, orderBy: { action: "asc" } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const qs = (p: number) => {
    const s = new URLSearchParams();
    if (sp.action) s.set("action", sp.action);
    if (sp.actor) s.set("actor", sp.actor);
    if (sp.result) s.set("result", sp.result);
    if (p > 1) s.set("page", String(p));
    return `/audit${s.size ? `?${s}` : ""}`;
  };

  return (
    <div className="mx-auto max-w-[1500px]">
      <PageHeader title="Audit Logs" description="Append-only record of every privileged action: who, what, which device, when, and whether it succeeded." />
      <form className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <select name="action" aria-label="Filter by action" defaultValue={sp.action ?? ""} className="h-8 rounded-md border border-input bg-surface px-2.5 text-[13px]">
          <option value="">All actions</option>
          {actions.map((a) => (
            <option key={a.action}>{a.action}</option>
          ))}
        </select>
        <input name="actor" defaultValue={sp.actor ?? ""} placeholder="Actor email" className="h-8 w-56 rounded-md border border-input bg-surface px-2.5 text-[13px] placeholder:text-muted-foreground" />
        <select name="result" aria-label="Filter by result" defaultValue={sp.result ?? ""} className="h-8 rounded-md border border-input bg-surface px-2.5 text-[13px]">
          <option value="">Any result</option>
          <option value="success">Succeeded</option>
          <option value="failed">Failed</option>
        </select>
        <button className="h-8 rounded-md border border-input bg-surface px-3 text-[13px] hover:bg-accent">Filter</button>
        <span className="ml-auto text-xs text-muted-foreground">{total} entries</span>
      </form>
      <Card>
        {logs.length === 0 ? (
          <EmptyState icon={<ScrollText />} title="No audit entries match" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Time</Th>
                <Th>Actor</Th>
                <Th>Action</Th>
                <Th>Target</Th>
                <Th>Result</Th>
                <Th>Source IP</Th>
                <Th>Details</Th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={String(l.id)}>
                  <Td className="text-muted-foreground">{formatDateTime(l.occurredAt)}</Td>
                  <Td>{l.actorEmail ?? "system"}</Td>
                  <Td>
                    <div className="text-[13px]">{actionLabel(l.action)}</div>
                    <div className="font-mono text-[11px] text-muted-foreground">{l.action}</div>
                  </Td>
                  <Td>
                    {l.device ? (
                      <Link href={`/devices/${l.device.id}?tab=activity`} className="hover:text-primary">
                        {l.device.hostname}
                      </Link>
                    ) : l.targetType ? (
                      <span className="text-muted-foreground">{l.targetType}</span>
                    ) : (
                      "-"
                    )}
                  </Td>
                  <Td>
                    <Badge tone={l.success ? "ok" : "crit"}>{l.success ? "success" : "failed"}</Badge>
                  </Td>
                  <Td className="font-mono text-xs text-muted-foreground">{l.ipAddress ?? "-"}</Td>
                  <Td className="max-w-[380px] truncate text-xs text-muted-foreground" title={detailsText(l.details) || undefined}>
                    {detailsText(l.details) || "-"}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-between border-t px-4 py-3 text-xs text-muted-foreground">
            <span>
              Page {page} of {pages}
            </span>
            <div className="flex gap-2">
              {page <= 1 ? (
                <Button variant="secondary" size="sm" disabled>Previous</Button>
              ) : (
                <Button asChild variant="secondary" size="sm">
                  <Link href={qs(page - 1)}>Previous</Link>
                </Button>
              )}
              {page >= pages ? (
                <Button variant="secondary" size="sm" disabled>Next</Button>
              ) : (
                <Button asChild variant="secondary" size="sm">
                  <Link href={qs(page + 1)}>Next</Link>
                </Button>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

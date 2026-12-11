import Link from "next/link";
import { redirect } from "next/navigation";
import { BarChart3 } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { relativeTime } from "@/lib/format";
import { datasetDef, reportConfigSchema, type ReportConfig } from "@/lib/report-config";
import { STARTERS } from "@/lib/report-starters";
import { Badge, Card, CardContent, CardHeader, CardTitle, PageHeader } from "@/components/ui/primitives";
import { DeleteReport, ReportBuilder } from "./report-builder";

export const metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ id?: string; starter?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "reports:export")) redirect("/");
  const sp = await searchParams;
  const saved = await prisma.savedReport.findMany({
    where: { OR: [{ createdById: user.id }, { shared: true }] },
    orderBy: { updatedAt: "desc" },
    include: { createdBy: { select: { name: true } } },
  });
  const open = sp.id ? saved.find((r) => r.id === sp.id) : undefined;
  const starter = sp.starter ? STARTERS[Number(sp.starter)] : undefined;
  let initial: ReportConfig = starter?.config ?? { dataset: "devices", columns: datasetDef("devices")!.defaultColumns, filters: [], groupBy: null, sort: null };
  if (open) {
    const parsed = reportConfigSchema.safeParse(open.config);
    if (parsed.success) initial = parsed.data;
  }
  const canEdit = open ? open.createdById === user.id || (open.shared && can(user.role, "settings:manage")) : true;
  return (
    <div className="mx-auto max-w-[1500px] space-y-4">
      <PageHeader
        title={open ? open.name : "Reports"}
        description={open ? `${datasetDef(open.dataset)?.label ?? open.dataset} · ${open.shared ? "shared" : "only you"} · by ${open.createdBy.name}, updated ${relativeTime(open.updatedAt)}` : "Build a report from your PCs, alerts, tickets, software, updates and changes, then save it or download it as CSV."}
        actions={
          open ? (
            <div className="flex gap-2">
              <Link href="/reports" className="inline-flex h-8 items-center rounded-md border border-input bg-surface px-3 text-[13px] hover:bg-accent">
                New report
              </Link>
              {canEdit && <DeleteReport id={open.id} name={open.name} />}
            </div>
          ) : undefined
        }
      />
      {!open && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Start from a common question</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-1 text-sm sm:grid-cols-2">
                {STARTERS.map((s, i) => (
                  <li key={s.name}>
                    <Link href={`/reports?starter=${i}`} className={sp.starter === String(i) ? "font-medium text-primary" : "text-primary underline-offset-2 hover:underline"}>
                      {s.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Saved reports</CardTitle>
            </CardHeader>
            {saved.length === 0 ? (
              <CardContent className="flex items-center gap-2 text-sm text-muted-foreground">
                <BarChart3 className="size-4" aria-hidden /> Reports you save appear here.
              </CardContent>
            ) : (
              <ul className="divide-y text-sm">
                {saved.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
                    <Link href={`/reports?id=${r.id}`} className="font-medium hover:text-primary">
                      {r.name}
                    </Link>
                    <span className="text-xs text-muted-foreground">{datasetDef(r.dataset)?.label}</span>
                    {r.shared && <Badge tone="info">Shared</Badge>}
                    <a href={`/api/reports/export?id=${r.id}`} className="ml-auto text-xs text-primary underline-offset-2 hover:underline">
                      CSV
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
      <Card>
        <CardContent className="pt-4">
          <ReportBuilder key={open?.id ?? sp.starter ?? "new"} initial={initial} saved={open ? { id: open.id, name: open.name, shared: open.shared, canEdit } : undefined} />
        </CardContent>
      </Card>
    </div>
  );
}

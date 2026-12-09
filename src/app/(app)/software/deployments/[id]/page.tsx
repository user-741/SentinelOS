import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { formatDateTime, relativeTime } from "@/lib/format";
import { countStatuses, statusText, statusTone } from "@/lib/execution-counts";
import { Badge, Card, CardHeader, CardTitle, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { AutoRefresh } from "@/components/auto-refresh";

export const metadata = { title: "Deployment" };

/** First useful line of a command's error output. */
const firstLine = (s: string | null) => (s ?? "").split(/\r?\n/).map((l) => l.trim()).find((l) => l && !/^At line|^\+|^ *CategoryInfo|^ *FullyQualifiedErrorId/.test(l)) ?? "";

export default async function DeploymentPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "software:view")) redirect("/");
  const { id } = await params;
  const d = await prisma.deployment.findUnique({
    where: { id },
    include: {
      package: true,
      createdBy: { select: { name: true } },
      executions: { orderBy: { createdAt: "asc" }, include: { device: { select: { id: true, hostname: true } } } },
    },
  });
  if (!d) notFound();
  const c = countStatuses(d.executions.map((e) => e.status));
  return (
    <div className="mx-auto max-w-[1300px]">
      <Link href="/software/deployments" className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-3.5" /> All deployments
      </Link>
      <PageHeader
        title={`${d.action === "INSTALL" ? "Install" : "Remove"} ${d.package.name}`}
        actions={c.pending > 0 ? <AutoRefresh seconds={10} generatedAt={new Date().toISOString()} /> : undefined}
        description={`Started ${formatDateTime(d.createdAt)} by ${d.createdBy.name}. ${c.succeeded} done, ${c.failed} failed, ${c.pending} waiting.${c.pending ? " PCs that are off pick it up when they next check in (within 24 hours)." : ""}`}
      />
      <Card>
        <CardHeader>
          <CardTitle>PCs</CardTitle>
        </CardHeader>
        <Table>
          <thead>
            <tr>
              <Th>PC</Th>
              <Th>Status</Th>
              <Th>Finished</Th>
              <Th>Details</Th>
            </tr>
          </thead>
          <tbody>
            {d.executions.map((e) => (
              <tr key={e.id}>
                <Td>
                  <Link href={`/devices/${e.device.id}?tab=commands`} className="font-medium hover:text-primary">
                    {e.device.hostname}
                  </Link>
                </Td>
                <Td>
                  <Badge tone={statusTone(e.status)}>{statusText(e.status)}</Badge>
                </Td>
                <Td className="text-muted-foreground">{e.completedAt ? relativeTime(e.completedAt) : "-"}</Td>
                <Td className="max-w-[560px] truncate text-xs text-muted-foreground" title={e.stderr ?? undefined}>
                  {e.status === "SUCCEEDED" ? "" : firstLine(e.stderr)}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

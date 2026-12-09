import Link from "next/link";
import { redirect } from "next/navigation";
import { Package } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { formatDateTime, relativeTime } from "@/lib/format";
import { countStatuses } from "@/lib/execution-counts";
import { Badge, Card, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { AutoRefresh } from "@/components/auto-refresh";
import { SoftwareTabs } from "../tabs";

export const metadata = { title: "Deployments" };

export default async function DeploymentsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "software:view")) redirect("/");
  const deployments = await prisma.deployment.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { package: { select: { name: true } }, createdBy: { select: { name: true } }, executions: { select: { status: true } } },
  });
  const anyPending = deployments.some((d) => countStatuses(d.executions.map((e) => e.status)).pending > 0);
  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader title="Software" description="Every application installed across your devices, and the apps you can install on them." actions={anyPending ? <AutoRefresh seconds={15} generatedAt={new Date().toISOString()} /> : undefined} />
      <SoftwareTabs current="/software/deployments" />
      <Card>
        {deployments.length === 0 ? (
          <EmptyState icon={<Package />} title="No deployments yet">
            Add an app to the <Link href="/software/library" className="text-primary underline underline-offset-2">App library</Link>, then choose Deploy.
          </EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>App</Th>
                <Th>Action</Th>
                <Th>Started</Th>
                <Th>By</Th>
                <Th>Done</Th>
                <Th>Failed</Th>
                <Th>Waiting</Th>
              </tr>
            </thead>
            <tbody>
              {deployments.map((d) => {
                const c = countStatuses(d.executions.map((e) => e.status));
                return (
                  <tr key={d.id}>
                    <Td>
                      <Link href={`/software/deployments/${d.id}`} className="font-medium hover:text-primary">
                        {d.package.name}
                      </Link>
                    </Td>
                    <Td>{d.action === "INSTALL" ? "Install" : "Remove"}</Td>
                    <Td className="text-muted-foreground" title={formatDateTime(d.createdAt)}>
                      {relativeTime(d.createdAt)}
                    </Td>
                    <Td className="text-muted-foreground">{d.createdBy.name}</Td>
                    <Td>{c.succeeded ? <Badge tone="ok">{c.succeeded}</Badge> : <span className="text-muted-foreground">0</span>}</Td>
                    <Td>{c.failed ? <Badge tone="crit">{c.failed}</Badge> : <span className="text-muted-foreground">0</span>}</Td>
                    <Td>{c.pending ? <Badge tone="info">{c.pending}</Badge> : <span className="text-muted-foreground">0</span>}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

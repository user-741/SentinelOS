import Link from "next/link";
import { redirect } from "next/navigation";
import { AppWindow, Download } from "lucide-react";
import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { Badge, Button, Card, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { SoftwareTabs } from "./tabs";

export const metadata = { title: "Software" };

type Row = { name: string; publisher: string | null; devices: bigint; versions: string[] };

export default async function SoftwarePage({ searchParams }: { searchParams: Promise<{ q?: string; app?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "software:view")) redirect("/");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const app = (sp.app ?? "").slice(0, 300);
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  const rows = await prisma.$queryRaw<Row[]>`
    SELECT name, MAX(publisher) AS publisher, COUNT(DISTINCT "deviceId") AS devices,
           ARRAY_REMOVE(ARRAY_AGG(DISTINCT version), NULL) AS versions
    FROM "InstalledApplication"
    ${q ? Prisma.sql`WHERE name ILIKE ${like} OR publisher ILIKE ${like}` : Prisma.empty}
    GROUP BY name
    ORDER BY COUNT(DISTINCT "deviceId") DESC, name
    LIMIT 500`;
  const detail = app
    ? await prisma.installedApplication.findMany({ where: { name: app }, orderBy: [{ version: "desc" }], include: { device: { select: { id: true, hostname: true, lastSeenAt: true } } } })
    : [];
  const total = await prisma.installedApplication.count();

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader
        title="Software"
        description="Every application installed across your devices, and the apps you can install on them."
        actions={
          can(user.role, "reports:export") && total > 0 ? (
            <Button asChild variant="secondary">
              <a href="/api/export/software">
                <Download /> Export CSV
              </a>
            </Button>
          ) : null
        }
      />
      <SoftwareTabs current="/software" />
      <form className="mb-3">
        <input name="q" defaultValue={q} placeholder="Search applications or publishers, e.g. Chrome" className="h-8 w-full max-w-md rounded-md border border-input bg-surface px-2.5 text-[13px] placeholder:text-muted-foreground" aria-label="Search software" />
      </form>
      <div className="grid gap-3 xl:grid-cols-[1fr_420px]">
        <Card>
          {rows.length === 0 ? (
            <EmptyState icon={<AppWindow />} title={total === 0 ? "No software inventory yet" : "Nothing matches your search"}>
              {total === 0 ? "Agents report installed applications a few minutes after they are installed, then every hour." : undefined}
            </EmptyState>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Application</Th>
                  <Th>Publisher</Th>
                  <Th className="text-right">Devices</Th>
                  <Th>Versions</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.name} className={app === r.name ? "bg-accent/60" : "hover:bg-accent/40"}>
                    <Td className="max-w-[360px] truncate">
                      <Link href={`/software?${new URLSearchParams({ ...(q ? { q } : {}), app: r.name })}`} className="font-medium hover:text-primary">
                        {r.name}
                      </Link>
                    </Td>
                    <Td className="max-w-[220px] truncate text-muted-foreground">{r.publisher ?? "-"}</Td>
                    <Td className="tabular text-right">{Number(r.devices)}</Td>
                    <Td className="text-xs text-muted-foreground">{r.versions.length > 1 ? <Badge tone="warn">{r.versions.length} versions</Badge> : r.versions[0] ?? "-"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        <Card className="h-fit">
          {!app ? (
            <EmptyState title="Select an application">See which devices have it and which version.</EmptyState>
          ) : (
            <div>
              <div className="border-b px-4 py-3">
                <div className="text-sm font-semibold">{app}</div>
                <div className="text-xs text-muted-foreground">Installed on {new Set(detail.map((d) => d.deviceId)).size} device(s)</div>
              </div>
              <div className="divide-y">
                {detail.map((d) => (
                  <Link key={d.id} href={`/devices/${d.device.id}?tab=applications`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-accent/40">
                    <span className="text-sm">{d.device.hostname}</span>
                    <span className="font-mono text-xs text-muted-foreground">{d.version ?? "-"}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

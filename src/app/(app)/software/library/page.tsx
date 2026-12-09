import Link from "next/link";
import { redirect } from "next/navigation";
import { Package } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { relativeTime } from "@/lib/format";
import { Badge, Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { SUGGESTED_PACKAGES } from "@/lib/software-packages";
import { SoftwareTabs } from "../tabs";
import { AddPackageForm, DeletePackageButton, DeployButton } from "./library-client";

export const metadata = { title: "App library" };

export default async function LibraryPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "software:view")) redirect("/");
  const [packages, devices, groups, lastRuns] = await Promise.all([
    prisma.softwarePackage.findMany({ orderBy: { name: "asc" }, include: { createdBy: { select: { name: true } }, _count: { select: { deployments: true } } } }),
    prisma.device.findMany({ where: { credential: { revokedAt: null } }, orderBy: { hostname: "asc" }, select: { id: true, hostname: true, group: { select: { name: true } } } }),
    prisma.deviceGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, _count: { select: { devices: true } } } }),
    prisma.deployment.findMany({ orderBy: { createdAt: "desc" }, distinct: ["packageId"], select: { packageId: true, createdAt: true } }),
  ]);
  const canManage = can(user.role, "packages:manage");
  const canDeploy = can(user.role, "software:deploy");
  const canRemove = can(user.role, "commands:destructive");
  const last = new Map(lastRuns.map((r) => [r.packageId, r.createdAt]));
  const existing = new Set(packages.map((p) => p.wingetId).filter(Boolean));

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader title="Software" description="Every application installed across your devices, and the apps you can install on them." />
      <SoftwareTabs current="/software/library" />
      <div className="grid gap-3 xl:grid-cols-[1fr_400px]">
        <Card className="h-fit min-w-0">
          <CardHeader>
            <CardTitle>Apps you can install</CardTitle>
            <Link href="/software/deployments" className="text-xs text-primary hover:underline">
              Deployment history
            </Link>
          </CardHeader>
          {packages.length === 0 ? (
            <EmptyState icon={<Package />} title="The library is empty">
              {canManage ? "Add an app on the right. Common apps can be added in one click." : "Ask an administrator to add apps."}
            </EmptyState>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>App</Th>
                  <Th>Source</Th>
                  <Th>Last deployed</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </thead>
              <tbody>
                {packages.map((p) => (
                  <tr key={p.id}>
                    <Td>
                      <div className="font-medium">{p.name}</div>
                      {p.notes && <div className="text-xs text-muted-foreground">{p.notes}</div>}
                    </Td>
                    <Td className="text-xs">
                      <Badge>{p.kind === "WINGET" ? "winget" : "MSI"}</Badge>{" "}
                      <span className="break-all font-mono text-muted-foreground">{p.kind === "WINGET" ? p.wingetId : p.msiUrl}</span>
                    </Td>
                    <Td className="text-xs text-muted-foreground">{last.has(p.id) ? relativeTime(last.get(p.id)!) : "Never"}</Td>
                    <Td className="text-right">
                      <div className="flex justify-end gap-1">
                        {canDeploy && (
                          <DeployButton
                            pkg={{ id: p.id, name: p.name, canUninstall: p.kind === "WINGET" || !!p.msiProductCode }}
                            devices={devices.map((d) => ({ id: d.id, hostname: d.hostname, group: d.group?.name ?? null }))}
                            groups={groups.map((g) => ({ id: g.id, name: g.name, count: g._count.devices }))}
                            canRemove={canRemove}
                          />
                        )}
                        {canManage && <DeletePackageButton id={p.id} name={p.name} />}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        {canManage && (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Add an app</CardTitle>
            </CardHeader>
            <CardContent>
              <AddPackageForm suggestions={SUGGESTED_PACKAGES.filter((s) => !existing.has(s.wingetId)).map((s) => ({ ...s }))} />
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

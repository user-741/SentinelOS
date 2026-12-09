import Link from "next/link";
import { ArrowDown, ArrowUp, Download, MonitorSmartphone, ShieldAlert, ShieldCheck, ShieldQuestion } from "lucide-react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { deviceListParams, inventoryFacets, listDevices, type DeviceListParams } from "@/lib/queries/devices";
import { formatPercent, relativeTime } from "@/lib/format";
import { Badge, Button, Card, EmptyState, Meter, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { FreshnessTag, HealthScore, StatusBadge } from "@/components/status";
import { DeviceFilters } from "./device-filters";
import { GroupManager } from "./group-manager";

export const metadata = { title: "Devices" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function DevicesPage({ searchParams }: { searchParams: SP }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const raw = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const parsed = deviceListParams.safeParse(raw);
  const params = parsed.success ? parsed.data : deviceListParams.parse({});
  const [{ rows, total, page, pages }, facets] = await Promise.all([listDevices(params), inventoryFacets()]);

  const href = (patch: Partial<DeviceListParams>) => {
    const next = { ...params, ...patch };
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) {
      if (v === "" || v === undefined) continue;
      if (((k === "status" || k === "compliance") && v === "ALL") || (k === "page" && v === 1) || (k === "sort" && v === "hostname") || (k === "dir" && v === "asc")) continue;
      qs.set(k, String(v));
    }
    const s = qs.toString();
    return s ? `/devices?${s}` : "/devices";
  };

  const SortHead = ({ field, children, className }: { field: DeviceListParams["sort"]; children: React.ReactNode; className?: string }) => {
    const active = params.sort === field;
    const dir = active && params.dir === "asc" ? "desc" : "asc";
    return (
      <Th className={className} aria-sort={active ? (params.dir === "asc" ? "ascending" : "descending") : undefined}>
        <Link href={href({ sort: field, dir, page: 1 })} className="inline-flex items-center gap-1 hover:text-foreground">
          {children}
          {active && (params.dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
        </Link>
      </Th>
    );
  };

  return (
    <div className="mx-auto max-w-[1500px]">
      <PageHeader
        title="Devices"
        description={`${total} device${total === 1 ? "" : "s"} ${params.q || params.status !== "ALL" || params.os || params.group || params.tag || params.compliance !== "ALL" ? "match your filters" : "enrolled"}`}
        actions={
          <>
            {can(user.role, "reports:export") && (
              <Button asChild variant="secondary">
                <a href="/api/export/devices">
                  <Download /> Export CSV
                </a>
              </Button>
            )}
            {can(user.role, "groups:manage") && <GroupManager groups={facets.groups} />}
          </>
        }
      />
      <DeviceFilters params={params} facets={facets} />

      <Card className="mt-3">
        {rows.length === 0 ? (
          <EmptyState icon={<MonitorSmartphone />} title={total === 0 && !params.q && params.status === "ALL" ? "No computers yet" : "No devices match these filters"}>
            {total === 0 && !params.q && params.status === "ALL" ? "Use Add device to install the agent on a Windows PC. It appears here within a minute." : "Try clearing the filters."}
          </EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <SortHead field="hostname">Hostname</SortHead>
                <SortHead field="status">Status</SortHead>
                <SortHead field="health">Health</SortHead>
                <Th>Security</Th>
                <Th>Owner</Th>
                <Th>Operating system</Th>
                <Th>IP address</Th>
                <SortHead field="cpu">CPU</SortHead>
                <SortHead field="memory">RAM</SortHead>
                <SortHead field="disk">Disk</SortHead>
                <SortHead field="lastSeen">Last check-in</SortHead>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-accent/40">
                  <Td>
                    <Link href={`/devices/${r.id}`} className="font-medium hover:text-primary">
                      {r.hostname}
                    </Link>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      {r.groupName && <Badge>{r.groupName}</Badge>}
                      {r.tags.slice(0, 2).map((t) => (
                        <Badge key={t} tone="info">
                          {t}
                        </Badge>
                      ))}
                    </div>
                  </Td>
                  <Td>
                    <StatusBadge status={r.status} />
                  </Td>
                  <Td>
                    <HealthScore score={r.health} />
                  </Td>
                  <Td>
                    {r.compliance === "compliant" ? (
                      <span className="inline-flex items-center gap-1 text-xs text-ok" title="All reported security checks pass">
                        <ShieldCheck className="size-4" /> OK
                      </span>
                    ) : r.compliance === "at_risk" ? (
                      <Link href={`/devices/${r.id}?tab=security`} className="inline-flex items-center gap-1 text-xs text-crit hover:underline" title="One or more security checks failed">
                        <ShieldAlert className="size-4" /> At risk
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" title="Not reported yet">
                        <ShieldQuestion className="size-4" /> -
                      </span>
                    )}
                  </Td>
                  <Td className="text-muted-foreground">{r.ownerName ?? "Unassigned"}</Td>
                  <Td>
                    <div>{r.osName}</div>
                    <div className="text-xs text-muted-foreground">{r.osVersion}</div>
                  </Td>
                  <Td className="font-mono text-xs">{r.ipAddress ?? "-"}</Td>
                  {(["cpu", "memory", "disk"] as const).map((k) => (
                    <Td key={k}>
                      <div className="flex items-center gap-2">
                        <Meter value={r.status === "OFFLINE" ? null : r[k]} className="w-12" />
                        <span className="tabular w-9 text-xs">{r.status === "OFFLINE" ? "-" : formatPercent(r[k])}</span>
                      </div>
                    </Td>
                  ))}
                  <Td>
                    <div className="text-xs">{relativeTime(r.lastSeenAt)}</div>
                    <FreshnessTag freshness={r.freshness} />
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
                  <Link href={href({ page: page - 1 })}>Previous</Link>
                </Button>
              )}
              {page >= pages ? (
                <Button variant="secondary" size="sm" disabled>Next</Button>
              ) : (
                <Button asChild variant="secondary" size="sm">
                  <Link href={href({ page: page + 1 })}>Next</Link>
                </Button>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

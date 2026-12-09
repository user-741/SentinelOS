"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Loader2, Search, X } from "lucide-react";
import { Button, Input, Select } from "@/components/ui/primitives";
import type { DeviceListParams } from "@/lib/queries/device-params";

type Facets = { os: string[]; groups: { id: string; name: string }[]; tags: string[] };

export function DeviceFilters({ params, facets }: { params: DeviceListParams; facets: Facets }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(params.q);

  function apply(patch: Partial<Record<keyof DeviceListParams, string>>) {
    const qs = new URLSearchParams();
    const next: Record<string, string> = {
      q: params.q,
      status: params.status,
      os: params.os,
      group: params.group,
      tag: params.tag,
      compliance: params.compliance,
      sort: params.sort,
      dir: params.dir,
      ...patch,
    };
    for (const [k, v] of Object.entries(next)) {
      if (!v || ((k === "status" || k === "compliance") && v === "ALL") || (k === "sort" && v === "hostname") || (k === "dir" && v === "asc")) continue;
      qs.set(k, v);
    }
    start(() => router.push(`${pathname}${qs.size ? `?${qs}` : ""}`));
  }

  // Debounced search
  useEffect(() => {
    if (q === params.q) return;
    const t = setTimeout(() => apply({ q }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const filtered = params.q || params.status !== "ALL" || params.os || params.group || params.tag || params.compliance !== "ALL";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:w-auto sm:min-w-[240px] sm:flex-1 md:max-w-sm">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search hostname, IP, serial or owner" className="pl-8" aria-label="Search devices" />
      </div>
      <Select value={params.status} onChange={(e) => apply({ status: e.target.value })} aria-label="Status">
        <option value="ALL">All statuses</option>
        <option value="ATTENTION">Needs attention</option>
        <option value="ONLINE">Online</option>
        <option value="WARNING">Warning</option>
        <option value="CRITICAL">Critical</option>
        <option value="OFFLINE">Offline</option>
        <option value="MAINTENANCE">Maintenance</option>
      </Select>
      <Select value={params.compliance} onChange={(e) => apply({ compliance: e.target.value })} aria-label="Security">
        <option value="ALL">Any security status</option>
        <option value="at_risk">Security at risk</option>
        <option value="compliant">Compliant</option>
        <option value="unknown">Not reported</option>
      </Select>
      <Select value={params.os} onChange={(e) => apply({ os: e.target.value })} aria-label="Operating system">
        <option value="">All operating systems</option>
        {facets.os.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </Select>
      <Select value={params.group} onChange={(e) => apply({ group: e.target.value })} aria-label="Group">
        <option value="">All groups</option>
        {facets.groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </Select>
      <Select value={params.tag} onChange={(e) => apply({ tag: e.target.value })} aria-label="Tag">
        <option value="">All tags</option>
        {facets.tags.map((t) => (
          <option key={t}>{t}</option>
        ))}
      </Select>
      {filtered && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setQ("");
            start(() => router.push(pathname));
          }}
        >
          <X /> Clear
        </Button>
      )}
      {pending && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading" />}
    </div>
  );
}

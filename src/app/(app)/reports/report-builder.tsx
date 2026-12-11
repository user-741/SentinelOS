"use client";

import { confirmDialog } from "@/components/confirm";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Plus, X } from "lucide-react";
import { Button, Input, Label, Select } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";
import { DATASETS, datasetDef, OPS, type ReportConfig } from "@/lib/report-config";

type Result = { columns: { key: string; label: string }[]; rows: string[][]; total: number; groups: { value: string; count: number }[] | null; truncated: boolean };


export function ReportBuilder({ initial, saved }: { initial: ReportConfig; saved?: { id: string; name: string; shared: boolean; canEdit: boolean } }) {
  const router = useRouter();
  const [c, setC] = useState<ReportConfig>(initial);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(saved?.name ?? "");
  const [shared, setShared] = useState(saved?.shared ?? false);
  const [msg, setMsg] = useState<string | null>(null);
  const def = datasetDef(c.dataset)!;
  const seq = useRef(0);

  // Re-run the preview shortly after each change.
  useEffect(() => {
    const n = ++seq.current;
    const t = setTimeout(async () => {
      setBusy("run");
      setError(null);
      const r = await apiRequest<Result>("/api/reports/run", "POST", { config: c });
      if (n !== seq.current) return;
      if (r.ok) setResult(r.data);
      else setError(r.error);
      setBusy(null);
    }, 350);
    return () => clearTimeout(t);
  }, [c]);

  const exportHref = useMemo(() => `/api/reports/export?config=${encodeURIComponent(JSON.stringify(c))}`, [c]);
  const fieldType = (k: string) => def.fields.find((f) => f.key === k)?.type ?? "text";

  function setDataset(key: ReportConfig["dataset"]) {
    const d = datasetDef(key)!;
    setC({ dataset: key, columns: d.defaultColumns, filters: [], groupBy: null, sort: null });
  }

  async function save(asNew: boolean) {
    setBusy("save");
    setMsg(null);
    const body = { name: name.trim(), shared, config: c };
    const r = saved && !asNew ? await apiRequest(`/api/reports/${saved.id}`, "PUT", body) : await apiRequest<{ report: { id: string } }>("/api/reports", "POST", body);
    setBusy(null);
    if (!r.ok) return setMsg(r.error);
    setMsg("Saved.");
    if (!saved || asNew) router.push(`/reports?id=${(r.data as { report: { id: string } }).report.id}`);
    else router.refresh();
  }

  const maxGroup = Math.max(1, ...(result?.groups ?? []).map((g) => g.count));
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <div className="space-y-4 text-sm">
          <div className="space-y-1.5">
            <Label htmlFor="rb-data">Report on</Label>
            <Select id="rb-data" className="w-full" value={c.dataset} onChange={(e) => setDataset(e.target.value as ReportConfig["dataset"])}>
              {DATASETS.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </Select>
          </div>
          <fieldset className="space-y-1">
            <legend className="mb-1 font-medium">Columns</legend>
            <div className="grid grid-cols-2 gap-x-2 gap-y-1">
              {def.fields.map((f) => (
                <label key={f.key} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={c.columns.includes(f.key)}
                    onChange={(e) => {
                      const cols = e.target.checked ? [...c.columns, f.key] : c.columns.filter((x) => x !== f.key);
                      if (cols.length) setC({ ...c, columns: def.fields.map((x) => x.key).filter((k) => cols.includes(k)) });
                    }}
                  />
                  {f.label}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-1 font-medium">Only show</legend>
            {c.filters.map((f, i) => {
              const fd = def.fields.find((x) => x.key === f.field)!;
              const ops = OPS[fd.type];
              const needsValue = !["empty", "not_empty", "true", "false"].includes(f.op);
              const set = (patch: Partial<typeof f>) => setC({ ...c, filters: c.filters.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return (
                <div key={i} className="space-y-1 rounded-md border p-2">
                  <div className="flex gap-1">
                    <Select aria-label="Field" className="min-w-0 flex-1" value={f.field} onChange={(e) => { const nd = def.fields.find((x) => x.key === e.target.value)!; set({ field: nd.key, op: OPS[nd.type][0].op, value: "" }); }}>
                      {def.fields.map((x) => (
                        <option key={x.key} value={x.key}>
                          {x.label}
                        </option>
                      ))}
                    </Select>
                    <Button variant="ghost" size="icon" aria-label="Remove this filter" onClick={() => setC({ ...c, filters: c.filters.filter((_, j) => j !== i) })}>
                      <X />
                    </Button>
                  </div>
                  <div className="flex gap-1">
                    <Select aria-label="Condition" value={f.op} onChange={(e) => set({ op: e.target.value })}>
                      {ops.map((o) => (
                        <option key={o.op} value={o.op}>
                          {o.label}
                        </option>
                      ))}
                    </Select>
                    {needsValue &&
                      (fd.type === "choice" ? (
                        <Select aria-label="Value" className="min-w-0 flex-1" value={f.value} onChange={(e) => set({ value: e.target.value })}>
                          <option value="">Choose...</option>
                          {fd.choices!.map((ch) => (
                            <option key={ch} value={ch}>
                              {ch.replace(/_/g, " ").toLowerCase()}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <Input aria-label="Value" className="min-w-0 flex-1" type={fd.type === "number" || fd.type === "date" ? "number" : "text"} value={f.value} onChange={(e) => set({ value: e.target.value })} />
                      ))}
                  </div>
                </div>
              );
            })}
            {c.filters.length < 10 && (
              <Button variant="secondary" size="sm" onClick={() => setC({ ...c, filters: [...c.filters, { field: def.fields[0].key, op: OPS[def.fields[0].type][0].op, value: "" }] })}>
                <Plus /> Add a filter
              </Button>
            )}
          </fieldset>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="rb-group">Count by</Label>
              <Select id="rb-group" className="w-full" value={c.groupBy ?? ""} onChange={(e) => setC({ ...c, groupBy: e.target.value || null })}>
                <option value="">No grouping</option>
                {def.fields.filter((f) => f.type !== "number").map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rb-sort">Sort by</Label>
              <Select
                id="rb-sort"
                className="w-full"
                value={c.sort ? `${c.sort.field}:${c.sort.dir}` : ""}
                onChange={(e) => {
                  const [field, dir] = e.target.value.split(":");
                  setC({ ...c, sort: field ? { field, dir: dir as "asc" | "desc" } : null });
                }}
              >
                <option value="">Default</option>
                {c.columns.flatMap((k) => {
                  const f = def.fields.find((x) => x.key === k)!;
                  const t = fieldType(k);
                  const [a, b] = t === "date" ? ["oldest first", "newest first"] : t === "number" ? ["smallest first", "largest first"] : ["A to Z", "Z to A"];
                  return [
                    <option key={`${k}:asc`} value={`${k}:asc`}>{`${f.label}, ${a}`}</option>,
                    <option key={`${k}:desc`} value={`${k}:desc`}>{`${f.label}, ${b}`}</option>,
                  ];
                })}
              </Select>
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm" role="status" aria-live="polite">
              {busy === "run" ? (
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" /> Running...
                </span>
              ) : result ? (
                <>
                  <strong>{result.total.toLocaleString("en-AU")}</strong> {def.noun}
                  {result.total === 1 ? "" : "s"}
                  {result.truncated ? " (first 50,000 read)" : ""}
                  {result.groups ? `, in ${result.groups.length} groups` : ""}
                </>
              ) : null}
            </p>
            <a href={exportHref} className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-accent">
              <Download className="size-4" /> Download CSV
            </a>
          </div>
          {error && (
            <p role="alert" className="text-sm text-crit">
              {error}
            </p>
          )}
          {result?.groups ? (
            <div className="space-y-1 rounded-md border p-3 text-sm">
              {result.groups.slice(0, 40).map((g) => (
                <div key={g.value} className="grid grid-cols-[minmax(0,14rem)_1fr_3.5rem] items-center gap-2">
                  <span className="truncate" title={g.value}>
                    {g.value}
                  </span>
                  <span className="h-3 rounded-sm bg-primary/70" style={{ width: `${Math.max(2, (g.count / maxGroup) * 100)}%` }} aria-hidden />
                  <span className="text-right tabular-nums">{g.count}</span>
                </div>
              ))}
              {result.groups.length > 40 && <p className="pt-1 text-xs text-muted-foreground">And {result.groups.length - 40} more in the CSV.</p>}
            </div>
          ) : result && result.rows.length > 0 ? (
            <div className="max-h-[560px] overflow-auto rounded-md border" tabIndex={0} role="region" aria-label="Report preview">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-surface">
                  <tr>
                    {result.columns.map((col) => (
                      <th key={col.key} scope="col" className="whitespace-nowrap border-b px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                        {col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((r, i) => (
                    <tr key={i} className="border-b last:border-0">
                      {r.map((v, j) => (
                        <td key={j} className="max-w-[280px] truncate px-3 py-1.5" title={v}>
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {result.total > result.rows.length && <p className="px-3 py-2 text-xs text-muted-foreground">Showing the first {result.rows.length}. Download the CSV for all {result.total.toLocaleString("en-AU")}.</p>}
            </div>
          ) : result ? (
            <p className="rounded-md border px-3 py-6 text-center text-sm text-muted-foreground">Nothing matches these filters.</p>
          ) : null}
        </div>
      </div>

      {(!saved || saved.canEdit) && (
        <div className="flex flex-wrap items-end gap-3 border-t pt-4">
          <div className="space-y-1.5">
            <Label htmlFor="rb-name">Report name</Label>
            <Input id="rb-name" className="w-72" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Laptops due for replacement" />
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Share with the team
          </label>
          <Button disabled={!!busy || !name.trim()} onClick={() => save(false)}>
            {busy === "save" ? "Saving..." : saved ? "Save changes" : "Save report"}
          </Button>
          {saved && (
            <Button variant="secondary" disabled={!!busy || !name.trim()} onClick={() => save(true)}>
              Save as new
            </Button>
          )}
          {msg && <span className="pb-2 text-sm text-muted-foreground">{msg}</span>}
        </div>
      )}
    </div>
  );
}

export function DeleteReport({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={busy}
      onClick={async () => {
        if (!await confirmDialog(`Delete the report "${name}"?`)) return;
        setBusy(true);
        const r = await apiRequest(`/api/reports/${id}`, "DELETE");
        if (r.ok) router.push("/reports");
        else {
          window.alert(r.error);
          setBusy(false);
        }
      }}
    >
      {busy ? "Deleting..." : "Delete"}
    </Button>
  );
}

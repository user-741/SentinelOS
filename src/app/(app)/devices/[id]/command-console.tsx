"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Loader2, Play, X } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, EmptyState, Input, Label, Select } from "@/components/ui/primitives";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/client-api";
import type { ParamSpec } from "@/lib/command-params";
import { formatDateTime, enumLabel } from "@/lib/format";

type Template = { key: string; name: string; description: string; parameters: ParamSpec[]; risk: "READ_ONLY" | "DISRUPTIVE" | "DESTRUCTIVE"; requiresConfirmation: boolean };
type HistoryRow = { id: string; status: string; exitCode: number | null; createdAt: string; completedAt: string | null; parameters: Record<string, unknown>; template: { name: string }; requestedBy: { name: string } };
type Job = HistoryRow & { stdout: string | null; stderr: string | null };

const STATUS_TONE: Record<string, "ok" | "crit" | "warn" | "info" | "neutral"> = { SUCCEEDED: "ok", FAILED: "crit", TIMED_OUT: "crit", CANCELLED: "neutral", QUEUED: "info", DISPATCHED: "info", RUNNING: "warn" };
const ACTIVE = new Set(["QUEUED", "DISPATCHED", "RUNNING"]);

function prettyOutput(s: string | null) {
  if (!s) return "";
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}

export function CommandConsole({ deviceId, canRun, canRunDestructive, offline }: { deviceId: string; canRun: boolean; canRunDestructive: boolean; offline: boolean }) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [selected, setSelected] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [openJob, setOpenJob] = useState<Job | null>(null);

  const load = useCallback(async () => {
    const r = await fetch(`/api/devices/${deviceId}/commands`);
    if (!r.ok) return;
    const d = await r.json();
    setTemplates(d.templates);
    setHistory(d.history);
  }, [deviceId]);

  useEffect(() => {
    load();
  }, [load]);

  // Refresh quickly while anything is in flight, and every 15 seconds otherwise, so jobs started
  // elsewhere (the Security tab, automation, another technician) show up without reloading.
  const active = history.some((h) => ACTIVE.has(h.status));
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, active ? 3000 : 15000);
    const onShow = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [active, load]);

  useEffect(() => {
    if (!openJob || !ACTIVE.has(openJob.status)) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/commands/${openJob.id}`);
      if (r.ok) setOpenJob((await r.json()).job);
    }, 2500);
    return () => clearInterval(t);
  }, [openJob]);

  const template = useMemo(() => templates.find((t) => t.key === selected), [templates, selected]);
  const allowed = (t: Template) => t.risk !== "DESTRUCTIVE" || canRunDestructive;

  async function run(confirm = false) {
    if (!template) return;
    if (template.requiresConfirmation && !confirm) return setConfirming(true);
    setBusy(true);
    setError(null);
    const params: Record<string, string> = {};
    for (const p of template.parameters) if (values[p.name] !== undefined && values[p.name] !== "") params[p.name] = values[p.name];
    const r = await apiRequest<{ id: string }>(`/api/devices/${deviceId}/commands`, "POST", { templateKey: template.key, parameters: params, confirm });
    setBusy(false);
    setConfirming(false);
    if (!r.ok) return setError(r.error);
    await load();
    openDetails(r.data.id);
  }

  const [opening, setOpening] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  async function openDetails(id: string) {
    setOpening(id);
    try {
      const r = await fetch(`/api/commands/${id}`);
      if (r.ok) setOpenJob((await r.json()).job);
      else setError("Couldn't load that command. Try again.");
    } catch {
      setError("Could not reach the server");
    } finally {
      setOpening(null);
    }
  }

  async function cancel(id: string) {
    setCancelling(id);
    const r = await apiRequest(`/api/commands/${id}`, "DELETE");
    if (!r.ok) setError(r.error);
    await load();
    setCancelling(null);
  }

  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,420px)_1fr]">
      <Card>
        <CardHeader>
          <CardTitle>Run an approved command</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!canRun && <p className="text-sm text-muted-foreground">Your role can view command history but not run commands.</p>}
          {offline && <p className="rounded-md border border-warn/30 bg-warn/10 px-3 py-2 text-sm text-warn">This device is offline. Commands will run when it next checks in.</p>}
          <div className="space-y-1.5">
            <Label htmlFor="tpl">Command</Label>
            <Select
              id="tpl"
              className="w-full"
              value={selected}
              disabled={!canRun}
              onChange={(e) => {
                setSelected(e.target.value);
                setValues({});
                setError(null);
              }}
            >
              <option value="">Choose a command…</option>
              <optgroup label="Diagnostics (read-only)">
                {templates.filter((t) => t.risk === "READ_ONLY").map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Actions (need confirmation)">
                {templates
                  .filter((t) => t.risk !== "READ_ONLY")
                  .map((t) => (
                    <option key={t.key} value={t.key} disabled={!allowed(t)}>
                      {t.name}
                      {!allowed(t) ? " (administrators only)" : ""}
                    </option>
                  ))}
              </optgroup>
            </Select>
          </div>
          {template && (
            <>
              <p className="text-sm text-muted-foreground">{template.description}</p>
              {template.parameters.map((p) => (
                <div key={p.name} className="space-y-1.5">
                  <Label htmlFor={`p-${p.name}`}>
                    {p.description}
                    {p.required ? "" : " (optional)"}
                  </Label>
                  {p.type === "enum" ? (
                    <Select id={`p-${p.name}`} className="w-full" value={values[p.name] ?? ""} onChange={(e) => setValues({ ...values, [p.name]: e.target.value })}>
                      <option value="">Choose…</option>
                      {p.values.map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </Select>
                  ) : (
                    <Input
                      id={`p-${p.name}`}
                      inputMode={p.type === "int" ? "numeric" : undefined}
                      placeholder={p.type === "int" ? `${p.min}–${p.max}` : undefined}
                      value={values[p.name] ?? ""}
                      onChange={(e) => setValues({ ...values, [p.name]: e.target.value })}
                      maxLength={253}
                    />
                  )}
                </div>
              ))}
              {template.risk !== "READ_ONLY" && (
                <p className="flex items-start gap-2 text-xs text-warn">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> This changes the device. You will be asked to confirm.
                </p>
              )}
              {error && <p className="text-sm text-crit">{error}</p>}
              <Button onClick={() => run(false)} disabled={!canRun || busy || !allowed(template)}>
                {busy ? <Loader2 className="animate-spin" /> : <Play />} Run
              </Button>
            </>
          )}
          <p className="text-xs text-muted-foreground">Only commands on the approved list can run. Every run is recorded in the audit log with your name.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>History</CardTitle>
          {active && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Waiting for the device…
            </span>
          )}
        </CardHeader>
        {history.length === 0 ? (
          <EmptyState title="No commands run on this device yet" />
        ) : (
          <div className="divide-y">
            {history.map((h) => (
              <div key={h.id} className="flex items-center gap-3 px-4 py-2.5">
                <button className="min-w-0 flex-1 text-left disabled:cursor-wait" disabled={opening === h.id} aria-busy={opening === h.id} onClick={() => openDetails(h.id)}>
                  <div className="flex items-center gap-1.5 truncate text-sm font-medium hover:text-primary">
                    {h.template.name}
                    {opening === h.id && <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {h.requestedBy.name} · {formatDateTime(h.createdAt)}
                    {Object.keys(h.parameters ?? {}).length ? ` · ${Object.entries(h.parameters).map(([k, v]) => `${k}=${v}`).join(", ")}` : ""}
                  </div>
                </button>
                <Badge tone={STATUS_TONE[h.status] ?? "neutral"}>{h.status === "DISPATCHED" ? "Sent" : enumLabel(h.status)}</Badge>
                {h.status === "QUEUED" && canRun && (
                  <Button variant="ghost" size="icon" onClick={() => cancel(h.id)} disabled={cancelling === h.id} aria-label="Cancel" title="Cancel">
                    {cancelling === h.id ? <Loader2 className="animate-spin" /> : <X />}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent title={`Run "${template?.name}"?`} description={template?.description}>
          <p className="text-sm">This will change the device. The action is recorded in the audit log under your name.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => run(true)} disabled={busy}>
              {busy && <Loader2 className="animate-spin" />} Yes, run it
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!openJob} onOpenChange={(o) => !o && setOpenJob(null)}>
        <DialogContent className="max-w-3xl" title={openJob?.template.name ?? "Command"} description={openJob ? `Requested by ${openJob.requestedBy.name} · ${formatDateTime(openJob.createdAt)}` : undefined}>
          {openJob && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm">
                <Badge tone={STATUS_TONE[openJob.status] ?? "neutral"}>{enumLabel(openJob.status)}</Badge>
                {openJob.exitCode !== null && <span className="text-muted-foreground">exit code {openJob.exitCode}</span>}
                {ACTIVE.has(openJob.status) && (
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> {openJob.status === "QUEUED" ? "Waiting for the device to pick this up (up to a minute)…" : "Running…"}
                  </span>
                )}
              </div>
              {openJob.stdout && <pre className="max-h-[50vh] overflow-auto rounded-md border bg-background p-3 font-mono text-xs leading-relaxed scrollbar-thin">{prettyOutput(openJob.stdout)}</pre>}
              {openJob.stderr && <pre className="max-h-48 overflow-auto rounded-md border border-crit/30 bg-crit/5 p-3 font-mono text-xs text-crit scrollbar-thin">{openJob.stderr}</pre>}
              {!openJob.stdout && !openJob.stderr && !ACTIVE.has(openJob.status) && <p className="text-sm text-muted-foreground">No output.</p>}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

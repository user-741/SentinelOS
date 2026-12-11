"use client";

import { confirmDialog } from "@/components/confirm";
import { useRefresh } from "@/lib/use-refresh";

import { useState } from "react";
import { Loader2, Plus, Play, Trash2 } from "lucide-react";
import { Button, Input, Label, Select } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/client-api";
import { ALERT_LABEL, SERVICE_PLACEHOLDER } from "@/lib/automation-rules";
import { HOUR_INTERVALS, WEEKDAYS } from "@/lib/schedule";

type Spec = { name: string; type: "string" | "int" | "enum"; values?: string[]; min?: number; max?: number; required: boolean; description: string };
type Template = { key: string; name: string; description: string; parameters: Spec[]; risk: string };
type Recipe = {
  id: string;
  name: string;
  description: string;
  trigger: "SCHEDULE" | "ALERT";
  alertType?: string;
  schedule?: { kind: "HOURLY" | "DAILY" | "WEEKLY"; timeOfDay?: string; weekdays?: number[]; intervalHours?: number };
  step: { templateKey: string; parameters: Record<string, string | number> };
  createTicket?: boolean;
};

const ENUM_TEXT: Record<string, string> = {
  Security: "Security updates",
  SecurityAndCritical: "Security and critical updates",
  All: "All updates (not feature upgrades)",
  Never: "Don't restart",
  IfNeeded: "Restart if needed (10-minute warning)",
};

export function WorkflowForm({ templates, groups, devices, recipes }: { templates: Template[]; groups: { id: string; name: string }[]; devices: { id: string; hostname: string }[]; recipes: Recipe[] }) {
  const { refresh } = useRefresh();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"pick" | "form">("pick");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [trigger, setTrigger] = useState<"SCHEDULE" | "ALERT">("SCHEDULE");
  const [kind, setKind] = useState<"HOURLY" | "DAILY" | "WEEKLY">("DAILY");
  const [time, setTime] = useState("03:00");
  const [days, setDays] = useState<number[]>([0]);
  const [hours, setHours] = useState(6);
  const [alertType, setAlertType] = useState("SERVICE_STOPPED");
  const [cooldown, setCooldown] = useState(60);
  const [makeTicket, setMakeTicket] = useState(false);
  const [templateKey, setTemplateKey] = useState(templates[0]?.key ?? "");
  const [params, setParams] = useState<Record<string, string>>({});
  const [targetKind, setTargetKind] = useState<"ALL" | "GROUP" | "TAG" | "DEVICES">("ALL");
  const [groupId, setGroupId] = useState(groups[0]?.id ?? "");
  const [tag, setTag] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const template = templates.find((t) => t.key === templateKey);

  function start(r?: Recipe) {
    setError(null);
    setName(r?.name ?? "");
    setDescription(r?.description ?? "");
    setTrigger(r?.trigger ?? "SCHEDULE");
    if (r?.alertType) setAlertType(r.alertType);
    setMakeTicket(!!r?.createTicket);
    if (r?.schedule) {
      setKind(r.schedule.kind);
      if (r.schedule.timeOfDay) setTime(r.schedule.timeOfDay);
      if (r.schedule.weekdays) setDays(r.schedule.weekdays);
      if (r.schedule.intervalHours) setHours(r.schedule.intervalHours);
    }
    setTemplateKey(r?.step.templateKey ?? templates[0]?.key ?? "");
    setParams(Object.fromEntries(Object.entries(r?.step.parameters ?? {}).map(([k, v]) => [k, String(v)])));
    setTargetKind("ALL");
    setStep("form");
  }

  async function save() {
    setError(null);
    if (!name.trim()) return setError("Give it a name.");
    const spec = template?.parameters ?? [];
    const parameters: Record<string, string | number> = {};
    for (const p of spec) {
      const v = params[p.name];
      if (v === undefined || v === "") continue;
      parameters[p.name] = p.type === "int" ? Number(v) : v;
    }
    setBusy(true);
    const r = await apiRequest("/api/automation", "POST", {
      name,
      description,
      trigger,
      ...(trigger === "SCHEDULE" ? { scheduleKind: kind, ...(kind === "HOURLY" ? { intervalHours: hours } : { timeOfDay: time }), ...(kind === "WEEKLY" ? { weekdays: days } : {}) } : { alertType, cooldownMinutes: cooldown, createTicket: makeTicket }),
      targetKind,
      ...(targetKind === "GROUP" ? { targetGroupId: groupId } : targetKind === "TAG" ? { targetTag: tag } : targetKind === "DEVICES" ? { targetDeviceIds: [...picked] } : {}),
      templateKey,
      parameters,
    });
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    setOpen(false);
    await refresh();
    setBusy(false);
  }

  const canUsePlaceholder = trigger === "ALERT" && alertType === "SERVICE_STOPPED" && templateKey === "restart-service";

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setStep("pick");
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus /> New automation
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl" title="New automation" description={step === "pick" ? "Start from a ready-made one, or build your own." : "Runs without asking each time, so check the details."}>
        {step === "pick" ? (
          <div className="space-y-2">
            {recipes.map((r) => (
              <button key={r.id} type="button" onClick={() => start(r)} className="block w-full rounded-md border px-3 py-2.5 text-left hover:border-primary/50 hover:bg-accent/40">
                <div className="text-sm font-medium">{r.name}</div>
                <div className="text-xs text-muted-foreground">{r.description}</div>
              </button>
            ))}
            <Button variant="secondary" className="w-full" onClick={() => start()}>
              Build my own
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="wf-name">Name</Label>
                <Input id="wf-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wf-desc">Description (optional)</Label>
                <Input id="wf-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
              </div>
            </div>

            <fieldset className="space-y-2 rounded-md border p-3">
              <legend className="px-1 text-sm font-medium">When</legend>
              <div className="flex gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input type="radio" checked={trigger === "SCHEDULE"} onChange={() => setTrigger("SCHEDULE")} /> On a schedule
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" checked={trigger === "ALERT"} onChange={() => setTrigger("ALERT")} /> When an alert opens
                </label>
              </div>
              {trigger === "SCHEDULE" ? (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="wf-kind" className="text-xs">
                      Repeat
                    </Label>
                    <Select id="wf-kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="h-8 text-xs">
                      <option value="HOURLY">Every few hours</option>
                      <option value="DAILY">Every day</option>
                      <option value="WEEKLY">On chosen days</option>
                    </Select>
                  </div>
                  {kind === "HOURLY" ? (
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="wf-hours" className="text-xs">
                        Every
                      </Label>
                      <Select id="wf-hours" value={hours} onChange={(e) => setHours(Number(e.target.value))} className="h-8 text-xs">
                        {HOUR_INTERVALS.map((h) => (
                          <option key={h} value={h}>
                            {h === 1 ? "hour" : `${h} hours`}
                          </option>
                        ))}
                      </Select>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="wf-time" className="text-xs">
                        At
                      </Label>
                      <Input id="wf-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-8 w-28 text-xs" />
                    </div>
                  )}
                  {kind === "WEEKLY" && (
                    <div className="flex flex-wrap gap-1" role="group" aria-label="Days">
                      {WEEKDAYS.map((d, i) => (
                        <label key={d} className="flex items-center gap-1 rounded border px-1.5 py-1 text-xs">
                          <input type="checkbox" checked={days.includes(i)} onChange={(e) => setDays(e.target.checked ? [...days, i] : days.filter((x) => x !== i))} />
                          {d.slice(0, 3)}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="wf-alert" className="text-xs">
                      Alert
                    </Label>
                    <Select id="wf-alert" value={alertType} onChange={(e) => setAlertType(e.target.value)} className="h-8 text-xs">
                      {Object.entries(ALERT_LABEL).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="wf-cool" className="text-xs">
                      Then wait before running again on that PC
                    </Label>
                    <Select id="wf-cool" value={cooldown} onChange={(e) => setCooldown(Number(e.target.value))} className="h-8 text-xs">
                      {[15, 60, 240, 1440].map((m) => (
                        <option key={m} value={m}>
                          {m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : m === 1440 ? "1 day" : `${m / 60} hours`}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <label className="flex items-center gap-2 text-xs sm:col-span-2">
                    <input type="checkbox" checked={makeTicket} onChange={(e) => setMakeTicket(e.target.checked)} />
                    Also open a ticket for the alert, so someone follows it up
                  </label>
                </div>
              )}
            </fieldset>

            <fieldset className="space-y-2 rounded-md border p-3">
              <legend className="px-1 text-sm font-medium">Does</legend>
              <Select aria-label="Command" value={templateKey} onChange={(e) => { setTemplateKey(e.target.value); setParams({}); }}>
                {templates.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.name}
                    {t.risk !== "READ_ONLY" ? " (changes the PC)" : ""}
                  </option>
                ))}
              </Select>
              {template && <p className="text-xs text-muted-foreground">{template.description}</p>}
              {template?.parameters.map((p) => (
                <div key={p.name} className="space-y-1">
                  <Label htmlFor={`wf-p-${p.name}`} className="text-xs">
                    {p.description}
                    {p.required ? "" : " (optional)"}
                  </Label>
                  {p.type === "enum" ? (
                    <Select id={`wf-p-${p.name}`} value={params[p.name] ?? ""} onChange={(e) => setParams({ ...params, [p.name]: e.target.value })} className="h-8 text-xs">
                      <option value="">Choose...</option>
                      {p.values?.map((v) => (
                        <option key={v} value={v}>
                          {ENUM_TEXT[v] ?? v}
                        </option>
                      ))}
                    </Select>
                  ) : canUsePlaceholder && p.name === "ServiceName" ? (
                    <Select id={`wf-p-${p.name}`} value={params[p.name] === SERVICE_PLACEHOLDER ? "stopped" : "fixed"} onChange={(e) => setParams({ ...params, [p.name]: e.target.value === "stopped" ? SERVICE_PLACEHOLDER : "" })} className="h-8 text-xs">
                      <option value="stopped">The service that stopped</option>
                      <option value="fixed">A service I name</option>
                    </Select>
                  ) : null}
                  {p.type !== "enum" && !(canUsePlaceholder && p.name === "ServiceName" && params[p.name] === SERVICE_PLACEHOLDER) && (
                    <Input id={canUsePlaceholder && p.name === "ServiceName" ? undefined : `wf-p-${p.name}`} aria-label={p.description} type={p.type === "int" ? "number" : "text"} min={p.min} max={p.max} value={params[p.name] ?? ""} onChange={(e) => setParams({ ...params, [p.name]: e.target.value })} className="h-8 text-xs" />
                  )}
                </div>
              ))}
            </fieldset>

            <fieldset className="space-y-2 rounded-md border p-3">
              <legend className="px-1 text-sm font-medium">PCs</legend>
              <div className="flex flex-wrap gap-4 text-sm">
                {(["ALL", "GROUP", "TAG", "DEVICES"] as const).map((k) => (
                  <label key={k} className="flex items-center gap-2">
                    <input type="radio" checked={targetKind === k} onChange={() => setTargetKind(k)} disabled={k === "GROUP" && groups.length === 0} />
                    {k === "ALL" ? "All PCs" : k === "GROUP" ? "A group" : k === "TAG" ? "PCs with a tag" : "Chosen PCs"}
                  </label>
                ))}
              </div>
              {targetKind === "GROUP" && (
                <Select aria-label="Group" value={groupId} onChange={(e) => setGroupId(e.target.value)} className="h-8 text-xs">
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
              )}
              {targetKind === "TAG" && <Input aria-label="Tag" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="for example finance" className="h-8 text-xs" />}
              {targetKind === "DEVICES" && (
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">
                  {devices.map((d) => (
                    <label key={d.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={picked.has(d.id)}
                        onChange={(e) => {
                          const n = new Set(picked);
                          if (e.target.checked) n.add(d.id);
                          else n.delete(d.id);
                          setPicked(n);
                        }}
                      />
                      {d.hostname}
                    </label>
                  ))}
                </div>
              )}
            </fieldset>

            {error && (
              <p role="alert" className="text-sm text-crit">
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setStep("pick")}>
                Back
              </Button>
              <Button className="flex-1" disabled={busy} onClick={save}>
                {busy && <Loader2 className="animate-spin" />}
                Save automation
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function WorkflowRowActions({ id, name, isEnabled, canRunNow }: { id: string; name: string; isEnabled: boolean; canRunNow: boolean }) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState(false);
  async function call(url: string, method: "POST" | "PATCH" | "DELETE", body?: unknown) {
    setBusy(true);
    const r = await apiRequest(url, method, body);
    if (!r.ok) {
      setBusy(false);
      return window.alert(r.error);
    }
    await refresh();
    setBusy(false);
  }
  return (
    <div className="flex items-center justify-end gap-1">
      {canRunNow && (
        <Button variant="ghost" size="sm" disabled={busy} onClick={async () => (await confirmDialog(`Run "${name}" now on all its PCs?`)) && call(`/api/automation/${id}/run`, "POST")}>
          <Play /> Run now
        </Button>
      )}
      <Button variant="ghost" size="sm" disabled={busy} onClick={() => call(`/api/automation/${id}`, "PATCH", { isEnabled: !isEnabled })}>
        {isEnabled ? "Turn off" : "Turn on"}
      </Button>
      <Button variant="ghost" size="icon" aria-label={`Delete ${name}`} disabled={busy} onClick={async () => (await confirmDialog(`Delete "${name}" and its history?`)) && call(`/api/automation/${id}`, "DELETE")}>
        <Trash2 />
      </Button>
    </div>
  );
}

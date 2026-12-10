"use client";

import { useState } from "react";
import { Button, Input, Label } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";
import { useRefresh } from "@/lib/use-refresh";
import { formatMinutes, PRIORITIES, type SlaPolicy } from "@/lib/sla";

function Saved({ msg }: { msg: { ok: boolean; text: string } | null }) {
  return (
    <span role="status" aria-live="polite" className={msg?.ok ? "text-sm text-ok" : "text-sm text-crit"}>
      {msg?.text ?? ""}
    </span>
  );
}

export function PortalSettings({ initial, portalUrl }: { initial: { portalTitle: string; emailRequesters: boolean; staffShortcut: boolean }; portalUrl: string | null }) {
  const { refresh } = useRefresh();
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg(null);
        const r = await apiRequest("/api/settings/helpdesk", "PUT", v);
        if (r.ok) await refresh();
        setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
        setBusy(false);
      }}
    >
      <p className="text-sm text-muted-foreground">
        Staff raise and follow their own requests in the portal{portalUrl ? (
          <>
            {" "}at <span className="font-mono text-foreground">{portalUrl}</span>
          </>
        ) : null}
        . Give someone access from their page under Employees.
      </p>
      <div className="max-w-xs space-y-1.5">
        <Label htmlFor="hd-title">Portal name</Label>
        <Input id="hd-title" value={v.portalTitle} maxLength={60} placeholder="IT help" onChange={(e) => setV({ ...v, portalTitle: e.target.value })} />
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={v.emailRequesters} onChange={(e) => setV({ ...v, emailRequesters: e.target.checked })} />
        <span>Email staff when their request is received, when a technician replies, and when it&apos;s resolved (needs the email server under Notifications)</span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={v.staffShortcut} onChange={(e) => setV({ ...v, staffShortcut: e.target.checked })} />
        <span>
          Add a &quot;Get IT help&quot; shortcut to the desktop and Start menu of PCs with the agent, and make those PCs trust the portal&apos;s certificate so browsers open it without a warning. The certificate
          only works for this portal. Turning this off removes both.
        </span>
      </label>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? "Saving..." : "Save"}
        </Button>
        <Saved msg={msg} />
      </div>
    </form>
  );
}

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const toHours = (m: number) => String(Math.round((m / 60) * 100) / 100);

export function SlaSettings({ initial }: { initial: SlaPolicy }) {
  const { refresh } = useRefresh();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [targets, setTargets] = useState(Object.fromEntries(PRIORITIES.map((p) => [p, { response: toHours(initial.targets[p].responseMinutes), resolve: toHours(initial.targets[p].resolveMinutes) }])) as Record<string, { response: string; resolve: string }>);
  const [allDay, setAllDay] = useState(initial.hours === null);
  const [hours, setHours] = useState(initial.hours ?? { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg(null);
        const r = await apiRequest("/api/settings/sla", "PUT", {
          enabled,
          targets: Object.fromEntries(PRIORITIES.map((p) => [p, { responseMinutes: Math.round(Number(targets[p].response) * 60), resolveMinutes: Math.round(Number(targets[p].resolve) * 60) }])),
          hours: allDay ? null : hours,
        });
        if (r.ok) await refresh();
        setMsg(r.ok ? { ok: true, text: "Saved. New tickets use these times." } : { ok: false, text: r.error });
        setBusy(false);
      }}
    >
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Track response and resolve times for tickets
      </label>
      {enabled && (
        <>
          <div className="overflow-x-auto">
            <table className="text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="pb-1 pr-4 font-medium">Priority</th>
                  <th className="pb-1 pr-4 font-medium">First response within (hours)</th>
                  <th className="pb-1 font-medium">Resolved within (hours)</th>
                </tr>
              </thead>
              <tbody>
                {PRIORITIES.map((p) => (
                  <tr key={p}>
                    <td className="py-1 pr-4">{p.charAt(0) + p.slice(1).toLowerCase()}</td>
                    {(["response", "resolve"] as const).map((k) => (
                      <td key={k} className="py-1 pr-4">
                        <Input
                          aria-label={`${p.toLowerCase()} ${k === "response" ? "first response" : "resolve"} hours`}
                          type="number"
                          min={0.1}
                          step={0.25}
                          className="w-28"
                          value={targets[p][k]}
                          onChange={(e) => setTargets({ ...targets, [p]: { ...targets[p], [k]: e.target.value } })}
                        />
                        <span className="ml-2 text-xs text-muted-foreground">{Number(targets[p][k]) > 0 ? formatMinutes(Number(targets[p][k]) * 60) : ""}</span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">When the clock runs</legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="sla-hours" checked={!allDay} onChange={() => setAllDay(false)} /> Working hours only
            </label>
            {!allDay && (
              <div className="ml-6 flex flex-wrap items-center gap-3 text-sm">
                {DAY.map((d, i) => (
                  <label key={d} className="flex items-center gap-1">
                    <input type="checkbox" checked={hours.days.includes(i)} onChange={(e) => setHours({ ...hours, days: e.target.checked ? [...hours.days, i].sort() : hours.days.filter((x) => x !== i) })} />
                    {d}
                  </label>
                ))}
                <label className="flex items-center gap-1">
                  from <Input type="time" aria-label="Start time" className="w-28" value={hours.start} onChange={(e) => setHours({ ...hours, start: e.target.value })} />
                </label>
                <label className="flex items-center gap-1">
                  to <Input type="time" aria-label="End time" className="w-28" value={hours.end} onChange={(e) => setHours({ ...hours, end: e.target.value })} />
                </label>
              </div>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="sla-hours" checked={allDay} onChange={() => setAllDay(true)} /> Around the clock
            </label>
          </fieldset>
          <p className="text-xs text-muted-foreground">The clock stops while a ticket is &quot;Waiting on user&quot;. Overdue tickets are sent to your notification channels.</p>
        </>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? "Saving..." : "Save"}
        </Button>
        <Saved msg={msg} />
      </div>
    </form>
  );
}

type Mail = { enabled: boolean; host: string; port: number; secure: boolean; user: string; folder: string; acceptUnknown: boolean; hasPassword: boolean; lastCheckedAt?: string; lastError?: string | null; lastCount?: number };

export function MailInSettings({ initial }: { initial: Mail | null }) {
  const { refresh } = useRefresh();
  const [v, setV] = useState({ enabled: initial?.enabled ?? false, host: initial?.host ?? "", port: initial?.port ?? 993, secure: initial?.secure ?? true, user: initial?.user ?? "", password: "", folder: initial?.folder ?? "INBOX", acceptUnknown: initial?.acceptUnknown ?? false });
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const body = () => ({ ...v, password: v.password || undefined });
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy("save");
        setMsg(null);
        const r = await apiRequest("/api/settings/mail-in", "PUT", body());
        if (r.ok) {
          setV({ ...v, password: "" });
          await refresh();
        }
        setMsg(r.ok ? { ok: true, text: v.enabled ? "Saved. New emails are checked every minute." : "Saved." } : { ok: false, text: r.error });
        setBusy(null);
      }}
    >
      <p className="text-sm text-muted-foreground">
        Staff can email a helpdesk address. New emails open a ticket for the employee with that email address, and replies with [#number] in the subject are added to the ticket. Auto-replies and mailing lists are ignored.
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} />
        Turn email into tickets
      </label>
      <div className="grid gap-3 sm:grid-cols-[1fr_110px]">
        <div className="space-y-1.5">
          <Label htmlFor="mi-host">IMAP server</Label>
          <Input id="mi-host" value={v.host} placeholder="outlook.office365.com" onChange={(e) => setV({ ...v, host: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mi-port">Port</Label>
          <Input id="mi-port" type="number" value={v.port} onChange={(e) => setV({ ...v, port: Number(e.target.value) })} />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="mi-user">Mailbox (user name)</Label>
          <Input id="mi-user" value={v.user} placeholder="helpdesk@example.com" autoComplete="off" onChange={(e) => setV({ ...v, user: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mi-pw">Password or app password</Label>
          <Input id="mi-pw" type="password" autoComplete="new-password" placeholder={initial?.hasPassword ? "Saved. Leave empty to keep it" : ""} value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="mi-folder">Folder</Label>
          <Input id="mi-folder" value={v.folder} onChange={(e) => setV({ ...v, folder: e.target.value })} />
        </div>
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input type="checkbox" checked={v.secure} onChange={(e) => setV({ ...v, secure: e.target.checked })} /> Use TLS (port 993)
        </label>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={v.acceptUnknown} onChange={(e) => setV({ ...v, acceptUnknown: e.target.checked })} />
        <span>Also open tickets for emails from addresses that aren&apos;t in Employees (they won&apos;t be linked to anyone)</span>
      </label>
      {initial?.lastCheckedAt && (
        <p className={initial.lastError ? "text-sm text-crit" : "text-sm text-muted-foreground"}>
          Last checked {new Date(initial.lastCheckedAt).toLocaleString("en-AU")}: {initial.lastError ? initial.lastError : `${initial.lastCount ?? 0} new email${initial.lastCount === 1 ? "" : "s"}`}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={!!busy}>
          {busy === "save" ? "Saving..." : "Save"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!!busy || !v.host || !v.user}
          onClick={async () => {
            setBusy("test");
            setMsg(null);
            const r = await apiRequest<{ message: string }>("/api/settings/mail-in/test", "POST", body());
            setMsg(r.ok ? { ok: true, text: r.data.message } : { ok: false, text: r.error });
            setBusy(null);
          }}
        >
          {busy === "test" ? "Connecting..." : "Test connection"}
        </Button>
        <Saved msg={msg} />
      </div>
    </form>
  );
}

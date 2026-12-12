"use client";

import { confirmDialog } from "@/components/confirm";
import { useRefresh } from "@/lib/use-refresh";

import { CopyButton } from "@/components/copy-button";
import { downloadText } from "@/lib/download";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Button, Input, Label, Select } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/client-api";

export function ChangePasswordForm() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    if (f.get("newPassword") !== f.get("confirm")) return setMsg({ ok: false, text: "New passwords do not match" });
    setBusy(true);
    const r = await apiRequest("/api/account/password", "POST", { currentPassword: f.get("currentPassword"), newPassword: f.get("newPassword") });
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    form.reset();
    setMsg({ ok: true, text: "Password changed. Other sessions were signed out." });
  }

  return (
    <form onSubmit={submit} className="space-y-2.5">
      <Input name="currentPassword" type="password" placeholder="Current password" autoComplete="current-password" required aria-label="Current password" />
      <Input name="newPassword" type="password" placeholder="New password" autoComplete="new-password" required minLength={12} aria-label="New password" />
      <Input name="confirm" type="password" placeholder="Confirm new password" autoComplete="new-password" required aria-label="Confirm new password" />
      {msg && <p className={msg.ok ? "text-sm text-ok" : "text-sm text-crit"}>{msg.text}</p>}
      <Button type="submit" variant="secondary" disabled={busy}>
        Update password
      </Button>
    </form>
  );
}

export function NewUserButton({ rules }: { rules: string }) {
  const { refresh } = useRefresh();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const r = await apiRequest("/api/users", "POST", { name: f.get("name"), email: f.get("email"), role: f.get("role"), password: f.get("password") });
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    setOpen(false);
    await refresh();
    setBusy(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus /> Add user
        </Button>
      </DialogTrigger>
      <DialogContent title="Add console user" description="Give the initial password to the user over a secure channel and ask them to change it after signing in.">
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="u-name">Name</Label>
            <Input id="u-name" name="name" required maxLength={120} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="u-email">Email</Label>
            <Input id="u-email" name="email" type="email" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="u-role">Role</Label>
            <Select id="u-role" name="role" defaultValue="TECHNICIAN" className="w-full">
              <option value="TECHNICIAN">Technician: monitor and troubleshoot devices</option>
              <option value="ADMIN">Administrator: full control incl. users and audit</option>
              <option value="VIEWER">Viewer: read-only</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="u-pw">Initial password</Label>
            <Input id="u-pw" name="password" type="password" required minLength={12} autoComplete="new-password" />
            <p className="text-xs text-muted-foreground">{rules}</p>
          </div>
          {error && <p className="text-sm text-crit">{error}</p>}
          <Button type="submit" disabled={busy}>
            Create user
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function UserRowActions({ user }: { user: { id: string; role: string; isActive: boolean; twoStep: boolean; name: string } }) {
  const { refresh } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [role, setRole] = useState(user.role);

  async function update(key: string, body: Record<string, unknown>) {
    setError(null);
    setBusy(key);
    if (typeof body.role === "string") setRole(body.role);
    const r = await apiRequest(`/api/users/${user.id}`, "PATCH", body);
    if (r.ok) await refresh();
    else {
      setRole(user.role);
      setError(r.error);
    }
    setBusy(null);
  }

  return (
    <div className="flex items-center justify-end gap-2">
      {error && <span className="max-w-[220px] truncate text-xs text-crit" title={error}>{error}</span>}
      <Select value={role} disabled={!!busy} onChange={(e) => update("role", { role: e.target.value })} className="h-8 text-xs" aria-label="Role">
        <option value="ADMIN">Admin</option>
        <option value="TECHNICIAN">Technician</option>
        <option value="VIEWER">Viewer</option>
      </Select>
      {user.twoStep && (
        <Button
          variant="ghost"
          size="sm"
          disabled={!!busy}
          onClick={async () => {
            if (!await confirmDialog(`Turn off two-step sign-in for ${user.name}? Do this only if they've lost their phone and recovery codes. They'll be signed out and can set it up again.`)) return;
            setError(null);
            setBusy("twostep");
            const r = await apiRequest(`/api/users/${user.id}/two-step`, "DELETE");
            if (r.ok) await refresh();
            else setError(r.error);
            setBusy(null);
          }}
        >
          {busy === "twostep" ? "Resetting..." : "Reset two-step"}
        </Button>
      )}
      <Button variant="ghost" size="sm" disabled={!!busy} onClick={() => update("active", { isActive: !user.isActive })}>
        {busy === "active" ? "Saving..." : user.isActive ? "Disable" : "Enable"}
      </Button>
    </div>
  );
}

type Rule = { type: string; enabled: boolean; threshold: number; durationSec: number; severity: string };
const RULE_TEXT: Record<string, { label: string; unit: string; duration: boolean }> = {
  HIGH_CPU: { label: "High CPU", unit: "% CPU or higher", duration: true },
  HIGH_MEMORY: { label: "High memory", unit: "% memory or higher", duration: true },
  LOW_DISK: { label: "Low disk space", unit: "% free or less", duration: false },
  DEVICE_OFFLINE: { label: "Stopped checking in", unit: "missed check-ins", duration: false },
  SERVICE_STOPPED: { label: "Critical service stopped", unit: "", duration: false },
  AGENT_SILENT: { label: "Agent silent", unit: "minutes", duration: false },
  DEFENDER_THREAT: { label: "Microsoft Defender found a threat", unit: "", duration: false },
  SECURITY_OFF: { label: "Antivirus or firewall turned off", unit: "", duration: false },
  AGENT_PROBLEM: { label: "Agent needs attention", unit: "", duration: false },
  REMOTE_TOOL: { label: "Unapproved remote-access tool installed", unit: "", duration: false },
  TAMPER: { label: "Someone tried to stop or remove the agent", unit: "", duration: false },
};

export function AlertRulesForm({ rules }: { rules: Rule[] }) {
  const { refresh } = useRefresh();
  const [state, setState] = useState(rules.filter((r) => RULE_TEXT[r.type] && r.type !== "AGENT_SILENT"));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<Rule>) => setState((s) => s.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function save() {
    setBusy(true);
    setMsg(null);
    const r = await apiRequest("/api/alert-rules", "PATCH", { rules: state });
    if (!r.ok) {
      setBusy(false);
      return setMsg({ ok: false, text: r.error });
    }
    setMsg({ ok: true, text: "Saved. New readings use these rules straight away." });
    await refresh();
    setBusy(false);
  }

  return (
    <div className="space-y-3">
      <div className="divide-y rounded-md border">
        {state.map((r, i) => {
          const t = RULE_TEXT[r.type];
          return (
            <div key={r.type} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
              <label className="flex w-48 items-center gap-2">
                <input type="checkbox" checked={r.enabled} onChange={(e) => set(i, { enabled: e.target.checked })} className="accent-[hsl(var(--primary))]" />
                {t.label}
              </label>
              {t.unit && (
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <Input type="number" value={r.threshold} onChange={(e) => set(i, { threshold: Number(e.target.value) })} className="h-8 w-20" aria-label={`${t.label} threshold`} />
                  {t.unit}
                </span>
              )}
              {t.duration && (
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  for
                  <Input type="number" value={Math.round(r.durationSec / 60)} min={1} max={60} onChange={(e) => set(i, { durationSec: Math.max(1, Number(e.target.value)) * 60 })} className="h-8 w-16" aria-label={`${t.label} duration in minutes`} />
                  minutes
                </span>
              )}
              <Select value={r.severity} onChange={(e) => set(i, { severity: e.target.value })} className="ml-auto h-8 text-xs" aria-label={`${t.label} severity`}>
                <option value="WARNING">Warning</option>
                <option value="CRITICAL">Critical</option>
                <option value="INFO">Info</option>
              </Select>
            </div>
          );
        })}
      </div>
      {msg && <p className={msg.ok ? "text-sm text-ok" : "text-sm text-crit"}>{msg.text}</p>}
      <Button variant="secondary" onClick={save} disabled={busy}>
        Save alert rules
      </Button>
    </div>
  );
}

/* ---------- two-step sign-in ---------- */

type Setup = { secret: string; qrSvg: string };

export function TwoStepCard({ enabled, recoveryCodesLeft, justUsedRecovery }: { enabled: boolean; recoveryCodesLeft: number; justUsedRecovery: number | null }) {
  const { refresh } = useRefresh();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [mode, setMode] = useState<"idle" | "disable" | "regenerate">("idle");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function call<T>(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const r = await apiRequest<T>("/api/account/two-step", "POST", body);
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return null;
    }
    return r.data;
  }

  if (codes)
    return (
      <div className="space-y-3">
        <p className="text-sm">
          Save these recovery codes somewhere safe, like a password manager. Each one lets you sign in once if you lose your phone. They won&apos;t be shown again.
        </p>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-md border bg-background p-3 font-mono text-sm sm:max-w-sm" aria-label="Recovery codes">
          {codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={codes.join("\n")} label="Copy codes" />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => downloadText("SentinelOS recovery codes.txt", `SentinelOS recovery codes\nEach code works once.\n\n${codes.join("\n")}\n`, "text/plain")}
          >
            Download
          </Button>
          <Button size="sm" onClick={async () => { await refresh(); setCodes(null); }}>
            I&apos;ve saved them
          </Button>
        </div>
      </div>
    );

  if (setup)
    return (
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const code = String(new FormData(e.currentTarget).get("code") ?? "");
          const d = await call<{ recoveryCodes: string[] }>({ action: "confirm", code });
          if (d) {
            setSetup(null);
            setCodes(d.recoveryCodes);
          }
        }}
      >
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Open an authenticator app on your phone, such as Microsoft Authenticator or Google Authenticator.</li>
          <li>Add an account and scan this QR code.</li>
          <li>Enter the 6-digit code the app shows.</li>
        </ol>
        <div className="flex flex-wrap items-start gap-4">
          <div className="size-40 shrink-0 rounded-md bg-white p-1.5 [&_svg]:size-full" role="img" aria-label="QR code for your authenticator app" dangerouslySetInnerHTML={{ __html: setup.qrSvg }} />
          <div className="min-w-0 space-y-1 text-xs text-muted-foreground">
            <div>Can&apos;t scan it? Enter this key in the app instead:</div>
            <code className="block break-all rounded border bg-background px-2 py-1 font-mono text-sm text-foreground">{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1.5">
            <Label htmlFor="twostep-code">Code</Label>
            <Input id="twostep-code" name="code" required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9 ]{6,7}" maxLength={7} className="w-36 font-mono tracking-widest" placeholder="123456" />
          </div>
          <Button type="submit" disabled={busy}>Turn on</Button>
          <Button type="button" variant="ghost" onClick={() => { setSetup(null); setError(null); }}>Cancel</Button>
        </div>
        {error && <p role="alert" className="text-sm text-crit">{error}</p>}
      </form>
    );

  if (!enabled)
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Off. With two-step sign-in, signing in needs your password and a code from an authenticator app on your phone, so a stolen password isn&apos;t enough.
        </p>
        <Button
          disabled={busy}
          onClick={async () => {
            const d = await call<Setup>({ action: "start" });
            if (d) setSetup(d);
          }}
        >
          Set up two-step sign-in
        </Button>
        {error && <p role="alert" className="text-sm text-crit">{error}</p>}
      </div>
    );

  return (
    <div className="space-y-3">
      <p className="text-sm">
        <span className="font-medium text-ok">On.</span> Signing in needs a code from your authenticator app. {recoveryCodesLeft} of 10 recovery codes left.
      </p>
      {justUsedRecovery !== null && (
        <p role="status" className="rounded-md border border-warn/30 bg-warn/10 px-3 py-2 text-sm text-warn">
          You signed in with a recovery code. {justUsedRecovery} left.{justUsedRecovery <= 3 ? " Create new codes now so you don't run out." : ""}
        </p>
      )}
      {mode === "idle" ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setMode("regenerate")}>New recovery codes</Button>
          <Button variant="ghost" size="sm" onClick={() => setMode("disable")}>Turn off</Button>
        </div>
      ) : (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const password = String(new FormData(e.currentTarget).get("password") ?? "");
            const d = await call<{ recoveryCodes?: string[] }>({ action: mode === "disable" ? "disable" : "new-recovery-codes", password });
            if (!d) return;
            setMode("idle");
            if (d.recoveryCodes) setCodes(d.recoveryCodes);
            else await refresh();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="twostep-password">{mode === "disable" ? "Enter your password to turn it off" : "Enter your password to replace your recovery codes"}</Label>
            <Input id="twostep-password" name="password" type="password" required autoComplete="current-password" className="w-64" />
          </div>
          <Button type="submit" variant={mode === "disable" ? "destructive" : "default"} disabled={busy}>
            {mode === "disable" ? "Turn off" : "Create new codes"}
          </Button>
          <Button type="button" variant="ghost" onClick={() => { setMode("idle"); setError(null); }}>Cancel</Button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-crit">{error}</p>}
    </div>
  );
}

/* ---------- notifications ---------- */

type Channel = { id: string; name: string; kind: string; target: string; minSeverity: string; notifyResolved: boolean; isEnabled: boolean; lastSentAt: string | null; lastError: string | null };
const KIND_LABEL: Record<string, string> = { EMAIL: "Email", TEAMS: "Microsoft Teams", SLACK: "Slack", DISCORD: "Discord", WEBHOOK: "Other webhook" };

export function NotificationSettings({ smtp, channels }: { smtp: { host: string; port: number; secure: boolean; user?: string; from: string; hasPassword: boolean } | null; channels: Channel[] }) {
  const { refresh } = useRefresh();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState("TEAMS");
  const [showSmtp, setShowSmtp] = useState(!smtp);

  async function call(url: string, method: "POST" | "PATCH" | "DELETE" | "PUT", body: unknown, ok: string) {
    setBusy(true);
    setMsg(null);
    const r = await apiRequest(url, method, body);
    if (!r.ok) {
      setBusy(false);
      return setMsg({ ok: false, text: r.error }), false;
    }
    setMsg({ ok: true, text: ok });
    await refresh();
    setBusy(false);
    return true;
  }

  return (
    <div className="space-y-5">
      <div>
        <h3 className="mb-1 text-sm font-medium">Where alerts go</h3>
        <p className="mb-3 text-xs text-muted-foreground">
          New alerts are sent within 30 seconds, with what changed on the PC beforehand. If more than 5 arrive at once (for example, a network outage), you get one summary instead.
        </p>
        {channels.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing set up yet.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {channels.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">
                    {c.name} <span className="text-xs font-normal text-muted-foreground">{KIND_LABEL[c.kind] ?? c.kind}</span>
                    {!c.isEnabled && <span className="ml-2 text-xs text-muted-foreground">(off)</span>}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {c.target} · {c.minSeverity === "CRITICAL" ? "Critical only" : "Warning and critical"}
                    {c.notifyResolved ? " · also when cleared" : ""}
                    {c.lastSentAt ? ` · last sent ${new Date(c.lastSentAt).toLocaleString("en-AU")}` : ""}
                  </div>
                  {c.lastError && <div className="text-xs text-crit">Last problem: {c.lastError}</div>}
                </div>
                <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => call(`/api/notifications/${c.id}/test`, "POST", undefined, `Test sent to ${c.name}. Check it arrived.`)}>
                  Send test
                </Button>
                <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => call(`/api/notifications/${c.id}`, "PATCH", { isEnabled: !c.isEnabled }, c.isEnabled ? "Turned off." : "Turned on.")}>
                  {c.isEnabled ? "Turn off" : "Turn on"}
                </Button>
                <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={async () => (await confirmDialog(`Delete ${c.name}?`)) && call(`/api/notifications/${c.id}`, "DELETE", undefined, "Deleted.")}>
                  Delete
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form
        className="space-y-3 rounded-md border p-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          const ok = await call(
            "/api/notifications",
            "POST",
            { name: f.get("name"), kind, target: f.get("target"), minSeverity: f.get("minSeverity"), notifyResolved: f.get("notifyResolved") === "on" },
            "Added. Use Send test to check it works.",
          );
          if (ok) form.reset();
        }}
      >
        <h3 className="text-sm font-medium">Add a place to send alerts</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="nc-kind">Type</Label>
            <Select id="nc-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(KIND_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nc-name">Name</Label>
            <Input id="nc-name" name="name" required maxLength={80} placeholder={kind === "EMAIL" ? "IT team inbox" : "IT alerts channel"} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="nc-target">{kind === "EMAIL" ? "Email addresses (separate with commas)" : "Webhook link"}</Label>
          <Input id="nc-target" name="target" required className={kind === "EMAIL" ? undefined : "font-mono"} placeholder={kind === "EMAIL" ? "it@yourcompany.com" : "https://..."} />
          <p className="text-xs text-muted-foreground">
            {kind === "TEAMS"
              ? "In Teams: open the channel, choose ... > Workflows > \"Post to a channel when a webhook request is received\", and copy the link it gives you."
              : kind === "SLACK"
                ? "In Slack: create an app with Incoming Webhooks turned on, add a webhook for the channel, and copy its link."
                : kind === "DISCORD"
                  ? "In Discord: Channel settings > Integrations > Webhooks > New webhook > Copy webhook URL."
                  : kind === "EMAIL"
                    ? smtp
                      ? "Sent through the email server below."
                      : "Set up the email server below first."
                    : "SentinelOS sends a JSON POST with subject and text."}{" "}
            {kind !== "EMAIL" && "The link is stored encrypted."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">
            Send
            <Select name="minSeverity" defaultValue="WARNING" className="h-8 text-xs" aria-label="Which alerts">
              <option value="WARNING">Warning and critical alerts</option>
              <option value="CRITICAL">Critical alerts only</option>
            </Select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="notifyResolved" /> Also tell me when alerts clear
          </label>
        </div>
        <Button type="submit" disabled={busy}>
          Add
        </Button>
      </form>

      <div className="rounded-md border p-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">Email server</h3>
          {smtp && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setShowSmtp(!showSmtp)}>
              {showSmtp ? "Hide" : "Change"}
            </Button>
          )}
        </div>
        {smtp && !showSmtp && (
          <p className="mt-1 text-xs text-muted-foreground">
            {smtp.host}:{smtp.port} {smtp.secure ? "(TLS)" : "(STARTTLS if offered)"} · from {smtp.from}
            {smtp.user ? ` · signs in as ${smtp.user}` : ""}
          </p>
        )}
        {showSmtp && (
          <form
            className="mt-3 grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void call(
                "/api/notifications/smtp",
                "PUT",
                { host: f.get("host"), port: Number(f.get("port")), secure: f.get("secure") === "on", user: f.get("user") || undefined, password: f.get("password") || undefined, from: f.get("from") },
                "Email server saved.",
              ).then((ok) => ok && setShowSmtp(false));
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="smtp-host">Server</Label>
              <Input id="smtp-host" name="host" required defaultValue={smtp?.host} placeholder="smtp.office365.com" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="smtp-port">Port</Label>
              <Input id="smtp-port" name="port" type="number" required defaultValue={smtp?.port ?? 587} min={1} max={65535} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="smtp-user">User name (optional)</Label>
              <Input id="smtp-user" name="user" defaultValue={smtp?.user} autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="smtp-pass">Password {smtp?.hasPassword ? "(leave blank to keep the saved one)" : "(optional)"}</Label>
              <Input id="smtp-pass" name="password" type="password" autoComplete="new-password" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="smtp-from">Send from</Label>
              <Input id="smtp-from" name="from" required defaultValue={smtp?.from} placeholder="SentinelOS <it-alerts@yourcompany.com>" />
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" name="secure" defaultChecked={smtp?.secure ?? false} /> Use TLS from the start (port 465)
            </label>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={busy}>
                Save email server
              </Button>
              <p className="mt-2 text-xs text-muted-foreground">Microsoft 365: smtp.office365.com, port 587, your mailbox and its password (SMTP AUTH must be allowed for the mailbox). Gmail: smtp.gmail.com, port 587, with an app password.</p>
            </div>
          </form>
        )}
      </div>
      {msg && (
        <p role="status" className={msg.ok ? "text-sm text-ok" : "text-sm text-crit"}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

export function UpdateCheckToggle({ enabled }: { enabled: boolean }) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState(false);
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={enabled}
        disabled={busy}
        onChange={async (e) => {
          setBusy(true);
          await apiRequest("/api/settings/update-check", "PUT", { enabled: e.target.checked });
          await refresh();
          setBusy(false);
        }}
      />
      Check for new versions (asks GitHub once every few hours; nothing about your PCs is sent)
    </label>
  );
}

export function RequireTwoStepToggle({ enabled, mine }: { enabled: boolean; mine: boolean }) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={enabled}
          disabled={busy || (!enabled && !mine)}
          onChange={async (e) => {
            const on = e.target.checked;
            if (on && !(await confirmDialog("Require two-step sign-in for everyone?\nPeople who haven't set it up will have to before they can use SentinelOS, and API tokens of people without it stop working.", { action: "Require it", destructive: false }))) return;
            setBusy(true);
            setError(null);
            const r = await apiRequest("/api/settings/security", "PUT", { requireTwoStep: on });
            if (!r.ok) setError(r.error);
            await refresh();
            setBusy(false);
          }}
        />
        <span>
          Require two-step sign-in for everyone
          <span className="block text-xs text-muted-foreground">
            {mine ? "Recommended. A stolen password alone can't get into SentinelOS, which controls all your computers." : "Set up two-step sign-in for your own account first, under Your account."}
          </span>
        </span>
      </label>
      {error && <p className="text-sm text-crit">{error}</p>}
    </div>
  );
}

export function AgentProtectionToggle({ enabled }: { enabled: boolean }) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState(false);
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-1"
        checked={enabled}
        disabled={busy}
        onChange={async (e) => {
          const on = e.target.checked;
          if (!on && !(await confirmDialog("Turn off agent protection?\nAdministrators on your Windows PCs will be able to stop or remove the agent without a removal code, and SentinelOS won't put things back.", { action: "Turn off" }))) return;
          setBusy(true);
          await apiRequest("/api/settings/agent-protection", "PUT", { enabled: on });
          await refresh();
          setBusy(false);
        }}
      />
      <span>
        Protect the agent on Windows PCs
        <span className="block text-xs text-muted-foreground">
          People can&apos;t stop, change or remove the agent, even as administrators. Anything they try is undone and raises an alert. To remove it on a PC, use the PC&apos;s removal code, or remove the PC here.
        </span>
      </span>
    </label>
  );
}

/* ---------- API tokens ---------- */

type Tok = { id: string; name: string; prefix: string; createdAt: string; lastUsedAt: string | null; expiresAt: string | null };

export function ApiTokens({ tokens }: { tokens: Tok[] }) {
  const { refresh } = useRefresh();
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Tokens give read-only access to the <a href="/help/api" className="text-primary underline underline-offset-2">SentinelOS API</a> for reports, dashboards and other tools. A token can see what you can see, and nothing more. Treat it like a password.
      </p>
      {created && (
        <div className="space-y-2 rounded-md border border-ok/30 bg-ok/10 p-3 text-sm">
          <p className="font-medium">Copy your new token now. It won&apos;t be shown again.</p>
          <code className="block break-all rounded border bg-background px-2 py-1.5 font-mono text-xs">{created}</code>
          <CopyButton text={created} />
        </div>
      )}
      {tokens.length > 0 && (
        <ul className="divide-y rounded-md border">
          {tokens.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{t.name}</div>
                <div className="text-xs text-muted-foreground">
                  <span className="font-mono">{t.prefix}_...</span> · created {new Date(t.createdAt).toLocaleDateString("en-AU")} · {t.lastUsedAt ? `last used ${new Date(t.lastUsedAt).toLocaleString("en-AU")}` : "never used"} · {t.expiresAt ? `expires ${new Date(t.expiresAt).toLocaleDateString("en-AU")}` : "doesn't expire"}
                </div>
              </div>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={async () => {
                  if (!await confirmDialog(`Revoke "${t.name}"? Anything using it stops working.`)) return;
                  setBusy(true);
                  const r = await apiRequest(`/api/tokens/${t.id}`, "DELETE");
                  if (!r.ok) {
                    setBusy(false);
                    return setError(r.error);
                  }
                  await refresh();
                  setBusy(false);
                }}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          setBusy(true);
          setError(null);
          const days = String(f.get("expires"));
          const r = await apiRequest<{ token: string }>("/api/tokens", "POST", { name: f.get("name"), expiresInDays: days === "never" ? null : Number(days) });
          if (!r.ok) {
            setBusy(false);
            return setError(r.error);
          }
          setCreated(r.data.token);
          form.reset();
          await refresh();
          setBusy(false);
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="tok-name">Name</Label>
          <Input id="tok-name" name="name" required maxLength={80} placeholder="Power BI report" className="w-56" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="tok-exp">Expires</Label>
          <Select id="tok-exp" name="expires" defaultValue="90">
            <option value="30">In 30 days</option>
            <option value="90">In 90 days</option>
            <option value="365">In a year</option>
            <option value="never">Never</option>
          </Select>
        </div>
        <Button type="submit" disabled={busy}>
          Create token
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-crit">
          {error}
        </p>
      )}
    </div>
  );
}

/* ---------- SentinelOS Relay ---------- */

type RelayView = { url: string | null; status: { state: string; error: string | null; since: string } | null };

export function RelaySettings({ initial, desktop }: { initial: RelayView; desktop: boolean }) {
  const { refresh } = useRefresh();
  const [url, setUrl] = useState(initial.url ?? "");
  const [view, setView] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // While it connects, check every few seconds so the status updates by itself.
  useEffect(() => {
    if (!view.url || view.status?.state === "connected") return;
    const t = setInterval(async () => {
      const r = await apiRequest<RelayView>("/api/settings/relay", "GET");
      if (r.ok) setView(r.data);
    }, 3000);
    return () => clearInterval(t);
  }, [view.url, view.status?.state]);

  async function save(next: string | null) {
    setBusy(true);
    setError(null);
    const r = await apiRequest<{ url: string | null }>("/api/settings/relay", "PUT", { url: next });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setUrl(r.data.url ?? "");
    setView({ url: r.data.url, status: null });
    await refresh();
  }

  const st = view.status?.state;
  const label = !view.url ? "Off" : st === "connected" ? "Connected" : st === "error" ? "Can't connect" : "Connecting…";
  const tone = !view.url ? "text-muted-foreground" : st === "connected" ? "text-ok" : st === "error" ? "text-crit" : "text-warn";

  return (
    <div className="space-y-2 text-sm">
      <p className="font-medium">Reach PCs on any network</p>
      <p className="text-xs text-muted-foreground">
        With a SentinelOS Relay, PCs check in, run commands and take remote control from anywhere: home, a hotel, 4G or a customer&apos;s office, with no VPN and no ports to open. The relay only passes encrypted traffic: PCs still check this console&apos;s certificate, so the relay can&apos;t read or change anything. You run your own relay for free;{" "}
        <a className="text-primary underline underline-offset-2" href="https://github.com/user-741/SentinelOS/blob/main/docs/RELAY.md" target="_blank" rel="noreferrer">
          here&apos;s how
        </a>
        .
      </p>
      {!desktop && <p className="text-xs text-warn">The relay works with the SentinelOS desktop app. A console on a server already has its own public address.</p>}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save(url.trim() || null);
        }}
      >
        <div className="min-w-64 flex-1 space-y-1">
          <Label htmlFor="relay-url">Relay address</Label>
          <Input id="relay-url" placeholder="https://sentinelos-relay.yourname.workers.dev" value={url} onChange={(e) => setUrl(e.target.value)} disabled={busy} />
        </div>
        <Button type="submit" disabled={busy || (url.trim() || null) === view.url}>
          Save
        </Button>
        {view.url && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void save(null)}>
            Turn off
          </Button>
        )}
      </form>
      <p className="text-xs" role="status" aria-live="polite">
        Status: <span className={`font-medium ${tone}`}>{label}</span>
        {st === "error" && view.status?.error ? <span className="text-muted-foreground"> ({view.status.error})</span> : null}
        {view.url && st === "connected" ? <span className="text-muted-foreground"> PCs learn the relay at their next check-in and use it whenever they can&apos;t reach this computer directly.</span> : null}
      </p>
      {error && (
        <p className="text-xs text-crit" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

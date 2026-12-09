"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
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
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const r = await apiRequest("/api/users", "POST", { name: f.get("name"), email: f.get("email"), role: f.get("role"), password: f.get("password") });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setOpen(false);
    router.refresh();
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
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  async function update(body: Record<string, unknown>) {
    setError(null);
    const r = await apiRequest(`/api/users/${user.id}`, "PATCH", body);
    if (!r.ok) return setError(r.error);
    router.refresh();
  }

  return (
    <div className="flex items-center justify-end gap-2">
      {error && <span className="max-w-[220px] truncate text-xs text-crit" title={error}>{error}</span>}
      <Select value={user.role} onChange={(e) => update({ role: e.target.value })} className="h-8 text-xs" aria-label="Role">
        <option value="ADMIN">Admin</option>
        <option value="TECHNICIAN">Technician</option>
        <option value="VIEWER">Viewer</option>
      </Select>
      {user.twoStep && (
        <Button
          variant="ghost"
          size="sm"
          onClick={async () => {
            if (!window.confirm(`Turn off two-step sign-in for ${user.name}? Do this only if they've lost their phone and recovery codes. They'll be signed out and can set it up again.`)) return;
            setError(null);
            const r = await apiRequest(`/api/users/${user.id}/two-step`, "DELETE");
            if (!r.ok) return setError(r.error);
            router.refresh();
          }}
        >
          Reset two-step
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={() => update({ isActive: !user.isActive })}>
        {user.isActive ? "Disable" : "Enable"}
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
};

export function AlertRulesForm({ rules }: { rules: Rule[] }) {
  const router = useRouter();
  const [state, setState] = useState(rules.filter((r) => RULE_TEXT[r.type] && r.type !== "AGENT_SILENT"));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<Rule>) => setState((s) => s.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function save() {
    setBusy(true);
    setMsg(null);
    const r = await apiRequest("/api/alert-rules", "PATCH", { rules: state });
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setMsg({ ok: true, text: "Saved. New readings use these rules straight away." });
    router.refresh();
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
              {r.type !== "SERVICE_STOPPED" && (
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
  const router = useRouter();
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
          <Button variant="secondary" size="sm" onClick={() => navigator.clipboard?.writeText(codes.join("\n"))}>
            Copy codes
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(new Blob([`SentinelOS recovery codes\nEach code works once.\n\n${codes.join("\n")}\n`], { type: "text/plain" }));
              a.download = "SentinelOS recovery codes.txt";
              a.click();
              URL.revokeObjectURL(a.href);
            }}
          >
            Download
          </Button>
          <Button size="sm" onClick={() => { setCodes(null); router.refresh(); }}>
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
            else router.refresh();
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

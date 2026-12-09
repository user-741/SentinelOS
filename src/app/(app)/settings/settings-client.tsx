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

export function UserRowActions({ user }: { user: { id: string; role: string; isActive: boolean } }) {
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
        <option value="ADMIN">admin</option>
        <option value="TECHNICIAN">technician</option>
        <option value="VIEWER">viewer</option>
      </Select>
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

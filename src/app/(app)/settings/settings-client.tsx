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

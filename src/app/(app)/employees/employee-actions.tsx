"use client";

import { useState } from "react";
import { useRefresh } from "@/lib/use-refresh";
import { Pencil, Plus } from "lucide-react";
import { Button, Input, Label } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/client-api";

type Emp = { id: string; name: string; email: string; department: string; jobTitle: string; isActive: boolean; adUsername?: string | null };

function EmployeeForm({ initial, onSaved }: { initial?: Emp; onSaved: () => void | Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = { name: f.get("name"), email: f.get("email"), department: f.get("department"), jobTitle: f.get("jobTitle"), adUsername: f.get("adUsername") ?? "" };
    setBusy(true);
    setError(null);
    const r = initial ? await apiRequest(`/api/employees/${initial.id}`, "PATCH", body) : await apiRequest("/api/employees", "POST", body);
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    await onSaved();
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {(
        [
          ["name", "Full name", "text"],
          ["email", "Email", "email"],
          ["department", "Department", "text"],
          ["jobTitle", "Job title", "text"],
        ] as const
      ).map(([k, label, type]) => (
        <div key={k} className="space-y-1.5">
          <Label htmlFor={`emp-${k}`}>{label}</Label>
          <Input id={`emp-${k}`} name={k} type={type} required defaultValue={initial?.[k]} maxLength={k === "email" ? 254 : 120} />
        </div>
      ))}
      <div className="space-y-1.5">
        <Label htmlFor="emp-adUsername">Windows sign-in name (optional)</Label>
        <Input id="emp-adUsername" name="adUsername" defaultValue={initial?.adUsername ?? ""} maxLength={64} placeholder="jsmith" className="font-mono" />
        <p className="text-xs text-muted-foreground">Their Active Directory user name, to check their account from their profile.</p>
      </div>
      {error && <p className="text-sm text-crit">{error}</p>}
      <Button type="submit" disabled={busy}>
        {initial ? "Save changes" : "Add employee"}
      </Button>
    </form>
  );
}

export function NewEmployeeButton() {
  const { refresh } = useRefresh();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus /> Add employee
        </Button>
      </DialogTrigger>
      <DialogContent title="Add employee">
        <EmployeeForm
          onSaved={async () => {
            await refresh();
            setOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

export function EmployeeActions({ employee }: { employee: Emp }) {
  const { refresh } = useRefresh();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  async function toggleActive() {
    setBusy(true);
    setError(null);
    const r = await apiRequest(`/api/employees/${employee.id}`, "PATCH", { isActive: !employee.isActive });
    if (r.ok) await refresh();
    else setError(r.error);
    setBusy(false);
  }

  return (
    <div className="flex items-center justify-end gap-1">
      {error && <span className="text-xs text-crit">{error}</span>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Edit ${employee.name}`}>
            <Pencil />
          </Button>
        </DialogTrigger>
        <DialogContent title={`Edit ${employee.name}`}>
          <EmployeeForm
            initial={employee}
            onSaved={async () => {
              await refresh();
              setOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
      <Button variant="ghost" size="sm" onClick={toggleActive} disabled={busy}>
        {busy ? "Saving..." : employee.isActive ? "Deactivate" : "Reactivate"}
      </Button>
    </div>
  );
}

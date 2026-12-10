"use client";

import { useRefresh } from "@/lib/use-refresh";

import { useState } from "react";
import { FolderTree, Trash2 } from "lucide-react";
import { Button, Input, Label } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/client-api";

type Group = { id: string; name: string; description: string | null; count: number };

export function GroupManager({ groups }: { groups: Group[] }) {
  const { refresh } = useRefresh();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await apiRequest("/api/device-groups", "POST", { name, description: description || undefined });
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    setName("");
    setDescription("");
    await refresh();
    setBusy(false);
  }

  const [removing, setRemoving] = useState<string | null>(null);
  async function remove(g: Group) {
    if (!confirm(`Delete group "${g.name}"? ${g.count} device(s) will become ungrouped.`)) return;
    setRemoving(g.id);
    const r = await apiRequest(`/api/device-groups/${g.id}`, "DELETE");
    if (r.ok) await refresh();
    else setError(r.error);
    setRemoving(null);
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary">
          <FolderTree /> Groups
        </Button>
      </DialogTrigger>
      <DialogContent title="Device groups" description="Groups organise devices by site, department or role. Assign devices to a group from the device page.">
        <ul className="divide-y rounded-md border">
          {groups.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">No groups yet.</li>}
          {groups.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <div className="text-sm font-medium">{g.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {g.count} device{g.count === 1 ? "" : "s"}
                  {g.description ? ` · ${g.description}` : ""}
                </div>
              </div>
              <Button variant="ghost" size="icon" onClick={() => remove(g)} disabled={removing === g.id} aria-label={`Delete ${g.name}`}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        <form onSubmit={create} className="mt-4 space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="g-name">New group name</Label>
            <Input id="g-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="g-desc">Description (optional)</Label>
            <Input id="g-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
          </div>
          {error && <p className="text-sm text-crit">{error}</p>}
          <Button type="submit" disabled={busy || !name.trim()}>
            Create group
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

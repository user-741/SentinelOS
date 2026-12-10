"use client";

import { useRefresh } from "@/lib/use-refresh";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Loader2, Trash2, Wrench, X } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Label, Select } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/client-api";

type Props = {
  device: { id: string; hostname: string; ownerId: string | null; groupId: string | null; tags: string[]; maintenanceMode: boolean };
  employees: { id: string; name: string; department: string }[];
  groups: { id: string; name: string }[];
  canDelete: boolean;
};

export function DeviceManagePanel({ device, employees, groups, canDelete }: Props) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tag, setTag] = useState("");
  // Server-confirmed copy of the editable fields, so rapid edits never show stale data
  // while background refreshes are in flight.
  const [state, setState] = useState(device);
  const serverKey = `${device.ownerId}|${device.groupId}|${device.tags.join(",")}|${device.maintenanceMode}`;
  useEffect(() => setState(device), [serverKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function patch(key: string, body: Record<string, unknown>) {
    setBusy(key);
    setError(null);
    const r = await apiRequest<{ device: Pick<Props["device"], "ownerId" | "groupId" | "tags" | "maintenanceMode"> }>(`/api/devices/${device.id}`, "PATCH", body);
    if (!r.ok) {
      setBusy(null);
      setError(r.error);
      return false;
    }
    setState((s) => ({ ...s, ...r.data.device }));
    await refresh();
    setBusy(null);
    return true;
  }

  function addTag(e: React.FormEvent) {
    e.preventDefault();
    const t = tag.trim().toLowerCase();
    if (!t || state.tags.includes(t)) return setTag("");
    patch("tags", { tags: [...state.tags, t] }).then((ok) => ok && setTag(""));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Manage</CardTitle>
        {busy && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="owner">Assigned to</Label>
          <Select id="owner" className="w-full" value={state.ownerId ?? ""} disabled={!!busy} onChange={(e) => patch("owner", { ownerId: e.target.value || null })}>
            <option value="">Unassigned</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name} · {e.department}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="group">Group</Label>
          <Select id="group" className="w-full" value={state.groupId ?? ""} disabled={!!busy} onChange={(e) => patch("group", { groupId: e.target.value || null })}>
            <option value="">No group</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tag">Tags</Label>
          <div className="flex flex-wrap gap-1">
            {state.tags.length === 0 && <span className="text-xs text-muted-foreground">No tags</span>}
            {state.tags.map((t) => (
              <Badge key={t} tone="info" className="pr-1">
                {t}
                <button
                  className="rounded hover:bg-primary/20"
                  aria-label={`Remove tag ${t}`}
                  disabled={!!busy}
                  onClick={() => patch("tags", { tags: state.tags.filter((x) => x !== t) })}
                >
                  <X className="size-3" />
                </button>
              </Badge>
            ))}
          </div>
          <form onSubmit={addTag} className="flex gap-2">
            <Input id="tag" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="e.g. finance, vip" maxLength={32} />
            <Button type="submit" variant="secondary" disabled={!!busy || !tag.trim()}>
              Add
            </Button>
          </form>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-md border p-3">
          <div>
            <div className="flex items-center gap-1.5 text-sm font-medium">
              <Wrench className="size-3.5" /> Maintenance mode
            </div>
            <div className="text-xs text-muted-foreground">Pauses alerts while you work on this computer.</div>
          </div>
          <Button
            variant={state.maintenanceMode ? "default" : "secondary"}
            size="sm"
            disabled={!!busy}
            onClick={() => patch("maint", { maintenanceMode: !state.maintenanceMode })}
            aria-pressed={state.maintenanceMode}
          >
            {state.maintenanceMode ? "On" : "Off"}
          </Button>
        </div>
        {error && <p className="text-sm text-crit">{error}</p>}
        {canDelete && <DecommissionDialog id={device.id} hostname={device.hostname} />}
      </CardContent>
    </Card>
  );
}

function DecommissionDialog({ id, hostname }: { id: string; hostname: string }) {
  const router = useRouter();
  const { refresh } = useRefresh();
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    setError(null);
    const r = await apiRequest(`/api/devices/${id}`, "DELETE", { confirmHostname: confirm });
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    router.replace("/devices");
    await refresh();
    setBusy(false);
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="text-crit hover:bg-crit/10 hover:text-crit">
          <Trash2 /> Remove device
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Remove device"
        description="This deletes the device and all of its history from SentinelOS. At its next check-in, the agent on that computer uninstalls itself. This cannot be undone."
      >
        <Label htmlFor="confirm">
          Type <span className="font-mono text-foreground">{hostname}</span> to confirm
        </Label>
        <Input id="confirm" className="mt-1.5" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
        {error && <p className="mt-2 text-sm text-crit">{error}</p>}
        <div className="mt-4 flex justify-end">
          <Button variant="destructive" disabled={busy || confirm !== hostname} onClick={run}>
            {busy && <Loader2 className="animate-spin" />}
            Remove device
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { useRefresh } from "@/lib/use-refresh";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { Button, Input, Label, Select } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/client-api";

type Opt = { id: string; name?: string; hostname?: string };

export function NewTicketButton({ devices, users, deviceId, employees = [], requesterId }: { devices: Opt[]; users: Opt[]; deviceId?: string; employees?: Opt[]; requesterId?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const r = await apiRequest<{ ticket: { id: string } }>("/api/tickets", "POST", {
      title: f.get("title"),
      description: f.get("description"),
      priority: f.get("priority"),
      deviceId: f.get("deviceId") || null,
      requesterId: f.get("requesterId") || null,
      assigneeId: f.get("assigneeId") || null,
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setOpen(false);
    router.push(`/tickets/${r.data.ticket.id}`);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus /> New ticket
        </Button>
      </DialogTrigger>
      <DialogContent title="New ticket">
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="t-title">Title</Label>
            <Input id="t-title" name="title" required minLength={3} maxLength={160} placeholder="e.g. Outlook keeps asking for a password" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="t-desc">What&apos;s happening?</Label>
            <textarea id="t-desc" name="description" required maxLength={10000} rows={4} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="t-pri">Priority</Label>
              <Select id="t-pri" name="priority" defaultValue="MEDIUM" className="w-full">
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-assignee">Assign to</Label>
              <Select id="t-assignee" name="assigneeId" defaultValue="" className="w-full">
                <option value="">Unassigned</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="t-device">Device (optional)</Label>
            <Select id="t-device" name="deviceId" defaultValue={deviceId ?? ""} className="w-full">
              <option value="">None</option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.hostname}
                </option>
              ))}
            </Select>
          </div>
          {employees.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="t-requester">For (optional)</Label>
              <Select id="t-requester" name="requesterId" defaultValue={requesterId ?? ""} className="w-full">
                <option value="">Nobody in particular</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          {error && <p className="text-sm text-crit">{error}</p>}
          <Button type="submit" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Create ticket
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TicketControls({ ticket, users, employees = [] }: { ticket: { id: string; status: string; priority: string; assigneeId: string | null; resolution: string | null; requesterId?: string | null }; users: Opt[]; employees?: Opt[] }) {
  const { refresh } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const [resolution, setResolution] = useState(ticket.resolution ?? "");

  // Show the new choice at once; put it back if saving fails.
  const [shown, setShown] = useState({ status: ticket.status, priority: ticket.priority, assigneeId: ticket.assigneeId ?? "", requesterId: ticket.requesterId ?? "" });
  const [saving, setSaving] = useState(false);
  async function update(body: Record<string, unknown>) {
    setError(null);
    setSaving(true);
    const before = shown;
    setShown((x) => ({ ...x, ...(body as Partial<typeof x>), ...(body.assigneeId === null ? { assigneeId: "" } : {}), ...(body.requesterId === null ? { requesterId: "" } : {}) }));
    const r = await apiRequest(`/api/tickets/${ticket.id}`, "PATCH", body);
    if (!r.ok) {
      setShown(before);
      setSaving(false);
      return setError(r.error);
    }
    setResolving(false);
    await refresh();
    setSaving(false);
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="st">Status</Label>
        <Select
          id="st"
          className="w-full"
          value={resolving ? "RESOLVED" : shown.status}
          disabled={saving}
          onChange={(e) => (e.target.value === "RESOLVED" && !ticket.resolution ? setResolving(true) : update({ status: e.target.value }))}
        >
          <option value="OPEN">Open</option>
          <option value="IN_PROGRESS">In progress</option>
          <option value="WAITING">Waiting on user</option>
          <option value="ESCALATED">Escalated</option>
          <option value="RESOLVED">Resolved</option>
          <option value="CLOSED">Closed</option>
        </Select>
      </div>
      {resolving && (
        <div className="space-y-2 rounded-md border p-3">
          <Label htmlFor="res">How was it resolved?</Label>
          <textarea id="res" rows={3} value={resolution} onChange={(e) => setResolution(e.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
          <div className="flex gap-2">
            <Button size="sm" disabled={!resolution.trim() || saving} onClick={() => update({ status: "RESOLVED", resolution })}>
              {saving ? "Saving..." : "Mark resolved"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setResolving(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="pr">Priority</Label>
        <Select id="pr" className="w-full" value={shown.priority} disabled={saving} onChange={(e) => update({ priority: e.target.value })}>
          <option value="LOW">Low</option>
          <option value="MEDIUM">Medium</option>
          <option value="HIGH">High</option>
          <option value="CRITICAL">Critical</option>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="as">Assignee</Label>
        <Select id="as" className="w-full" value={shown.assigneeId} disabled={saving} onChange={(e) => update({ assigneeId: e.target.value || null })}>
          <option value="">Unassigned</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </Select>
      </div>
      {employees.length > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor="rq">For</Label>
          <Select id="rq" className="w-full" value={shown.requesterId} disabled={saving} onChange={(e) => update({ requesterId: e.target.value || null })}>
            <option value="">Nobody yet</option>
            {employees.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
        {saving ? "Saving..." : ""}
      </p>
      {error && <p className="text-sm text-crit">{error}</p>}
    </div>
  );
}

export function CommentBox({ ticketId, requesterName }: { ticketId: string; requesterName: string | null }) {
  const { refresh } = useRefresh();
  const [body, setBody] = useState("");
  const [toRequester, setToRequester] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await apiRequest(`/api/tickets/${ticketId}/comments`, "POST", { body, toRequester });
        if (!r.ok) {
          setBusy(false);
          return setError(r.error);
        }
        setBody("");
        await refresh();
        setBusy(false);
      }}
    >
      {requesterName && (
        <div className="flex rounded-md border bg-surface p-0.5 text-sm" role="radiogroup" aria-label="Who sees this">
          <button type="button" role="radio" aria-checked={!toRequester} onClick={() => setToRequester(false)} className={!toRequester ? "rounded bg-accent px-3 py-1 font-medium" : "rounded px-3 py-1 text-muted-foreground"}>
            Internal note
          </button>
          <button type="button" role="radio" aria-checked={toRequester} onClick={() => setToRequester(true)} className={toRequester ? "rounded bg-accent px-3 py-1 font-medium" : "rounded px-3 py-1 text-muted-foreground"}>
            Reply to {requesterName}
          </button>
        </div>
      )}
      <textarea
        aria-label={toRequester ? `Reply to ${requesterName}` : "Internal note"}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={3}
        maxLength={10000}
        placeholder={toRequester ? `${requesterName} sees this in the portal and gets it by email.` : "Only technicians see this: what you checked, what you changed."}
        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground"
      />
      {error && <p className="text-sm text-crit">{error}</p>}
      <Button type="submit" size="sm" disabled={busy || !body.trim()}>
        {busy ? "Saving..." : toRequester ? "Send reply" : "Add note"}
      </Button>
    </form>
  );
}

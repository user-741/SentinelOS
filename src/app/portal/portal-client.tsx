"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogOut } from "lucide-react";
import { Button, Input, Label, Select } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";
import { useRefresh } from "@/lib/use-refresh";

const area = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground";

export function NewRequestForm({ devices, impact }: { devices: { id: string; hostname: string }[]; impact: { value: string; label: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        setError(null);
        const r = await apiRequest<{ ticket: { id: string } }>("/api/portal/tickets", "POST", {
          title: f.get("title"),
          description: f.get("description"),
          priority: f.get("priority"),
          deviceId: f.get("deviceId") || null,
        });
        if (!r.ok) {
          setBusy(false);
          return setError(r.error);
        }
        router.push(`/portal/tickets/${r.data.ticket.id}?new=1`);
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="np-title">What&apos;s wrong?</Label>
        <Input id="np-title" name="title" required minLength={3} maxLength={160} placeholder="For example: Outlook won't open" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="np-desc">Details</Label>
        <textarea id="np-desc" name="description" required rows={4} maxLength={10000} className={area} placeholder="What happened, any error message, and when it started." />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="np-impact">How much is this stopping you?</Label>
          <Select id="np-impact" name="priority" defaultValue="MEDIUM" className="w-full">
            {impact.map((i) => (
              <option key={i.value} value={i.value}>
                {i.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="np-device">Which computer?</Label>
          <Select id="np-device" name="deviceId" defaultValue={devices.length === 1 ? devices[0].id : ""} className="w-full">
            <option value="">Not about a computer, or another one</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.hostname}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-crit">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {busy && <Loader2 className="animate-spin" />}
        {busy ? "Sending..." : "Send to IT"}
      </Button>
    </form>
  );
}

export function PortalReply({ ticketId, waiting }: { ticketId: string; waiting: boolean }) {
  const { refresh } = useRefresh();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-2 border-t pt-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await apiRequest(`/api/portal/tickets/${ticketId}/comments`, "POST", { body });
        if (r.ok) {
          setBody("");
          await refresh();
        } else setError(r.error);
        setBusy(false);
      }}
    >
      <Label htmlFor="pr-body">{waiting ? "IT is waiting for your reply" : "Add more information"}</Label>
      <textarea id="pr-body" value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={10000} className={area} />
      {error && (
        <p role="alert" className="text-sm text-crit">
          {error}
        </p>
      )}
      <Button type="submit" size="sm" disabled={busy || !body.trim()}>
        {busy ? "Sending..." : "Send"}
      </Button>
    </form>
  );
}

export function PortalResolveButtons({ ticketId, closed = false }: { ticketId: string; closed?: boolean }) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function act(action: "close" | "reopen") {
    setBusy(action);
    setError(null);
    const r = await apiRequest(`/api/portal/tickets/${ticketId}`, "PATCH", { action });
    if (r.ok) await refresh();
    else setError(r.error);
    setBusy(null);
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!closed && (
        <Button size="sm" disabled={!!busy} onClick={() => act("close")}>
          {busy === "close" ? "Saving..." : "Yes, it's fixed"}
        </Button>
      )}
      <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => act("reopen")}>
        {busy === "reopen" ? "Saving..." : closed ? "Open it again" : "No, it's still not working"}
      </Button>
      {error && <span className="text-sm text-crit">{error}</span>}
    </div>
  );
}

export function PortalSignOut() {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
        window.location.replace("/portal/login");
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <LogOut />} Sign out
    </Button>
  );
}

export function WelcomeForm({ token, rules }: { token: string; rules: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        if (f.get("password") !== f.get("confirm")) return setError("The two passwords don't match");
        setBusy(true);
        setError(null);
        const r = await apiRequest("/api/portal/welcome", "POST", { token, password: f.get("password") });
        if (!r.ok) {
          setBusy(false);
          return setError(r.error);
        }
        window.location.replace("/portal");
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="w-pw">Choose a password</Label>
        <Input id="w-pw" name="password" type="password" autoComplete="new-password" required aria-describedby="w-rules" />
        <p id="w-rules" className="text-xs text-muted-foreground">
          {rules}
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="w-pw2">Type it again</Label>
        <Input id="w-pw2" name="confirm" type="password" autoComplete="new-password" required />
      </div>
      {error && (
        <p role="alert" className="text-sm text-crit">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? "Saving..." : "Save and continue"}
      </Button>
    </form>
  );
}

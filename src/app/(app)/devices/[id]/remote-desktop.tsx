"use client";

import { useRefresh } from "@/lib/use-refresh";

import { downloadText } from "@/lib/download";

import { useState } from "react";
import { Loader2, MonitorUp } from "lucide-react";
import { Button, Input, Label } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/client-api";
import type { RdpState } from "@/lib/rdp";
import { RemoteControlSection } from "./remote-control";

export function RemoteDesktopButton({ deviceId, hostname, state, canEnable, remoteControl, tunnel }: { deviceId: string; hostname: string; state: RdpState; canEnable: boolean; remoteControl: boolean; tunnel: boolean }) {
  const { refresh } = useRefresh();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [reason, setReason] = useState("");
  // Through SentinelOS works on any network, so it's the first choice in the desktop app.
  const [address, setAddress] = useState(tunnel ? "sentinelos" : state.available ? (state.address ?? "") : "");
  const choice = state.available ? state.choices.find((c) => c.address === address) : undefined;

  async function turnOn() {
    setBusy(true);
    setMsg(null);
    const r = await apiRequest(`/api/devices/${deviceId}/commands`, "POST", { templateKey: "enable-remote-desktop", parameters: {}, confirm: true });
    if (!r.ok) {
      setBusy(false);
      return setMsg({ ok: false, text: r.error });
    }
    setMsg({ ok: true, text: "Turning it on. This takes about a minute; then you can connect." });
    await refresh();
    setBusy(false);
  }

  async function connect() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/devices/${deviceId}/remote`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason, address: address || undefined }) });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        return setMsg({ ok: false, text: b.error ?? `Couldn't start (${res.status})` });
      }
      downloadText(res.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? `${hostname}.rdp`, await res.text(), "application/x-rdp");
      setMsg({ ok: true, text: address === "sentinelos" ? "Open the downloaded file. The PC connects within a few seconds; then sign in with an account on that PC." : "Opening Remote Desktop Connection. Sign in with an account on that PC." });
    } catch {
      setMsg({ ok: false, text: "Could not reach the server" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setMsg(null); }}>
      <DialogTrigger asChild>
        <Button variant="secondary">
          <MonitorUp /> Remote access
        </Button>
      </DialogTrigger>
      <DialogContent title={`Remote access to ${hostname}`} description={tunnel ? "Both work on any network. Remote Desktop needs Windows Pro." : "Remote control works anywhere. Remote Desktop needs Windows Pro and your network or a VPN."}>
        <div className="space-y-4 text-sm">
          {remoteControl && <RemoteControlSection deviceId={deviceId} />}
          <h3 className="border-t pt-3 font-semibold">Remote Desktop</h3>
          {!state.available ? (
            <p>{state.reason}</p>
          ) : !state.enabled ? (
            <>
              <p>Remote Desktop is off on this PC. Turning it on allows sign-ins with Network Level Authentication and opens the Remote Desktop firewall rules. You can turn it off again from Commands.</p>
              {canEnable ? (
                <Button disabled={busy} onClick={turnOn}>
                  {busy && <Loader2 className="animate-spin" />}
                  Turn on Remote Desktop
                </Button>
              ) : (
                <p className="text-muted-foreground">Ask a technician or administrator to turn it on.</p>
              )}
            </>
          ) : !state.address && !tunnel ? (
            <p>This PC hasn&apos;t reported an IP address yet.</p>
          ) : (
            <>
              {tunnel || state.choices.length > 1 ? (
                <div className="space-y-1.5">
                  <Label htmlFor="rdp-addr">Connect</Label>
                  <select id="rdp-addr" value={address} onChange={(e) => setAddress(e.target.value)} className="h-8 w-full rounded-md border border-input bg-surface px-2.5 text-[13px]">
                    {tunnel && <option value="sentinelos">Through SentinelOS (any network)</option>}
                    {state.choices.map((c) => (
                      <option key={c.address} value={c.address}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              {address === "sentinelos" ? (
                <p>Goes through SentinelOS, so it works wherever the PC is (with the relay set up when it&apos;s away from your network), and nothing on the PC is opened to the network. Sign in with an account on that PC.</p>
              ) : (
                <>
                  <p>
                    Connects to <span className="font-mono">{address}{state.port !== 3389 ? `:${state.port}` : ""}</span>. {choice?.reason ?? ""} Sign in with an account on that PC (for example its local administrator, or your domain account).
                  </p>
                  {choice?.kind === "public" && <p className="text-crit">Don&apos;t open Remote Desktop to the internet. Use a VPN.</p>}
                  {!tunnel && state.choices.every((c) => c.kind !== "vpn") && (
                    <p className="text-xs text-muted-foreground">
                      For PCs away from the office, put this computer and the PC on the same VPN (Tailscale, Headscale, NetBird, ZeroTier or WireGuard). SentinelOS then picks the VPN address automatically.
                    </p>
                  )}
                </>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="rdp-reason">Reason (recorded in the audit log)</Label>
                <Input id="rdp-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Helping Sam with Outlook" maxLength={300} />
              </div>
              <Button disabled={busy || reason.trim().length < 3} onClick={connect}>
                {busy && <Loader2 className="animate-spin" />}
                Connect
              </Button>
            </>
          )}
          {msg && (
            <p role="status" className={msg.ok ? "text-ok" : "text-crit"}>
              {msg.text}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

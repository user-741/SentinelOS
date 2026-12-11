"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";
import { useRefresh } from "@/lib/use-refresh";
import { formatRustdeskId } from "@/lib/remote-control";
import { confirmDialog } from "@/components/confirm";

export type RustdeskInfo = { id: string | null; version: string | null; pending: boolean };

/** Remote control with RustDesk: works on every Windows edition, Home included, and without a VPN. */
export function RemoteControlSection({ deviceId, info, canSetUp }: { deviceId: string; info: RustdeskInfo; canSetUp: boolean }) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [creds, setCreds] = useState<{ id: string; password: string } | null>(null);

  async function setUp() {
    if (info.id && !(await confirmDialog("Make a new remote-control password?\nThe old password stops working.", { action: "New password", destructive: false }))) return;
    setBusy(true);
    setMsg(null);
    const r = await apiRequest(`/api/devices/${deviceId}/commands`, "POST", { templateKey: "setup-remote-control", parameters: {}, confirm: true });
    setMsg(r.ok ? { ok: true, text: "Setting up. This takes a few minutes the first time; this window updates when it's ready." } : { ok: false, text: r.error });
    await refresh();
    setBusy(false);
  }

  async function show() {
    setBusy(true);
    setMsg(null);
    const r = await apiRequest<{ id: string; password: string }>(`/api/devices/${deviceId}/remote-control`, "GET");
    if (r.ok) setCreds(r.data);
    else setMsg({ ok: false, text: r.error });
    setBusy(false);
  }

  return (
    <section className="space-y-2">
      <h3 className="font-semibold">Remote control</h3>
      {info.id ? (
        <>
          <p>
            See and control this PC from anywhere with RustDesk (free). RustDesk ID <span className="font-mono">{formatRustdeskId(info.id)}</span>
            {info.version ? `, version ${info.version}` : ""}.
          </p>
          {creds ? (
            <div className="space-y-1 rounded-md border p-3">
              <p>
                ID: <span className="select-all font-mono">{creds.id}</span>
              </p>
              <p>
                Password: <span className="select-all font-mono">{creds.password}</span>
              </p>
              <p className="text-xs text-muted-foreground">Open RustDesk on this computer, enter the ID, then the password. Viewing these is recorded in the audit log.</p>
            </div>
          ) : (
            <Button disabled={busy} onClick={show}>
              {busy && <Loader2 className="animate-spin" />}
              Show ID and password
            </Button>
          )}
          <p className="text-xs text-muted-foreground">
            You need RustDesk on this computer too: download it from <span className="font-mono">rustdesk.com/download</span>.
            {canSetUp && (
              <>
                {" "}
                <button type="button" className="underline underline-offset-2" disabled={busy} onClick={setUp}>
                  Make a new password
                </button>
              </>
            )}
          </p>
        </>
      ) : info.pending ? (
        <p className="text-muted-foreground">Setting up remote control. This takes a few minutes the first time.</p>
      ) : (
        <>
          <p>Install RustDesk (free and open source) on this PC so you can see and control it from anywhere. It works on every Windows edition, including Home, and doesn&apos;t need a VPN. SentinelOS sets a strong password and keeps it encrypted.</p>
          {canSetUp ? (
            <Button disabled={busy} onClick={setUp}>
              {busy && <Loader2 className="animate-spin" />}
              Set up remote control
            </Button>
          ) : (
            <p className="text-muted-foreground">Ask a technician or administrator to set it up.</p>
          )}
        </>
      )}
      {msg && (
        <p role="status" className={msg.ok ? "text-ok" : "text-crit"}>
          {msg.text}
        </p>
      )}
    </section>
  );
}

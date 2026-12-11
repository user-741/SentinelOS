"use client";

import { useState } from "react";
import { Button } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";
import { formatDateTime } from "@/lib/format";

type Props = {
  deviceId: string;
  /** "on" locked, "pending" turned on but the PC hasn't confirmed, "error" locking failed, "off", "old" agent too old, "unsupported" Mac/Linux. */
  state: "on" | "pending" | "error" | "off" | "old" | "unsupported";
  error: string | null;
  removedAt: string | null;
  removedBy: string | null;
  canSeeCode: boolean;
};

const TEXT: Record<Props["state"], string> = {
  on: "On. People on this PC can't stop, change or remove the agent, even as administrators. Anything they try is undone and raises an alert.",
  pending: "Turning on. The PC confirms at its next check-in, usually within a minute.",
  error: "On, but the PC couldn't lock the agent.",
  off: "Off for all PCs. Turn it on in Settings, under Device connections.",
  old: "Turning on after the agent updates itself, usually within a few minutes.",
  unsupported: "Only available on Windows PCs. On Macs and Linux computers, people who aren't administrators (root) already can't remove the agent.",
};

/** Agent protection status, and the removal code for administrators. */
export function AgentProtectionPanel({ deviceId, state, error, removedAt, removedBy, canSeeCode }: Props) {
  const [code, setCode] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function show() {
    setBusy(true);
    setMsg(null);
    const r = await apiRequest<{ code: string }>(`/api/devices/${deviceId}/removal-code`, "GET");
    if (r.ok) setCode(r.data.code);
    else setMsg(r.error);
    setBusy(false);
  }
  return (
    <div className="space-y-2 rounded-md border p-4 text-sm">
      <h3 className="font-semibold">Agent protection</h3>
      {removedAt ? (
        <p className="text-muted-foreground">
          The agent was removed on this PC on {formatDateTime(removedAt)}
          {removedBy ? ` by ${removedBy}` : ""}, using the removal code. The PC is kept here with its history, in maintenance mode.
        </p>
      ) : (
        <>
          <p className={state === "error" ? "text-crit" : "text-muted-foreground"}>
            {TEXT[state]}
            {state === "error" && error ? ` ${error}` : ""}
          </p>
          {canSeeCode && (state === "on" || state === "error" || state === "pending") && (
            <div className="space-y-1">
              <p className="text-muted-foreground">
                To remove the agent on the PC itself, run C:\ProgramData\SentinelOS\Agent\uninstall.ps1 as administrator and enter this PC&apos;s removal code. Or remove the PC here, which always works.
              </p>
              {code ? (
                <p>
                  Removal code: <span className="select-all font-mono text-base tracking-wider">{code}</span>
                </p>
              ) : (
                <Button size="sm" variant="outline" disabled={busy} onClick={show}>
                  {busy ? "Loading..." : "Show removal code"}
                </Button>
              )}
              {msg && <p className="text-crit">{msg}</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

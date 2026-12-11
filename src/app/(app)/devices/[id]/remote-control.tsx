"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button, Input, Label } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";

/** Starts a remote-control session and opens the viewer. Works on every Windows edition. */
export function RemoteControlSection({ deviceId }: { deviceId: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    const r = await apiRequest<{ session: string; viewerUrl: string }>(`/api/devices/${deviceId}/remote-control`, "POST", { reason });
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    try {
      sessionStorage.setItem(`sentinel.remote.${r.data.session}`, r.data.viewerUrl);
    } catch {
      /* the viewer reports it can't find the session */
    }
    router.push(`/devices/${deviceId}/remote/${r.data.session}`);
  }

  return (
    <section className="space-y-2">
      <h3 className="font-semibold">Remote control</h3>
      <p>
        See and control the screen of whoever is signed in, right here in SentinelOS. Works on every Windows edition, including Home. Nothing is installed: the person at the PC sees a banner with your name and can stop sharing at any time.
      </p>
      <div className="space-y-1.5">
        <Label htmlFor="rc-reason">Reason (recorded in the audit log)</Label>
        <Input id="rc-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Helping Sam with Outlook" maxLength={300} />
      </div>
      <Button disabled={busy || reason.trim().length < 3} onClick={start}>
        {busy && <Loader2 className="animate-spin" />}
        Start remote control
      </Button>
      {error && (
        <p role="status" className="text-crit">
          {error}
        </p>
      )}
    </section>
  );
}

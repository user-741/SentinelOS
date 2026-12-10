"use client";

import { useState } from "react";
import { ShieldAlert } from "lucide-react";
import { Button, Select } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";
import { useRefresh } from "@/lib/use-refresh";

/** Isolate a PC (administrators) or release it. */
export function IsolationControls({ deviceId, hostname, isolatedSince, pending, canIsolate, canRelease }: { deviceId: string; hostname: string; isolatedSince: string | null; pending: string | null; canIsolate: boolean; canRelease: boolean }) {
  const { refresh } = useRefresh();
  const [hours, setHours] = useState("0");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function run(templateKey: string, parameters: Record<string, string>, confirmText: string) {
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    setMsg(null);
    const r = await apiRequest(`/api/devices/${deviceId}/commands`, "POST", { templateKey, parameters, confirm: true });
    if (r.ok) {
      setMsg({ ok: true, text: "Sent. It takes effect when the PC next checks in, usually within a minute." });
      await refresh();
    } else setMsg({ ok: false, text: r.error });
    setBusy(false);
  }
  if (isolatedSince)
    return (
      <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-md border border-crit/40 bg-crit/10 px-4 py-3 text-sm">
        <ShieldAlert className="size-5 shrink-0 text-crit" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{hostname} is isolated from the network</p>
          <p className="text-muted-foreground">Since {new Date(isolatedSince).toLocaleString("en-AU")}. Only SentinelOS can reach it: you can still scan it, collect information and run commands.</p>
        </div>
        {canRelease &&
          (pending === "release-isolation" ? (
            <span className="text-muted-foreground">Releasing...</span>
          ) : (
            <Button size="sm" disabled={busy} onClick={() => run("release-isolation", {}, `Release ${hostname}? It can use the network again.`)}>
              {busy ? "Sending..." : "Release"}
            </Button>
          ))}
        {msg && <p className={msg.ok ? "w-full text-ok" : "w-full text-crit"}>{msg.text}</p>}
      </div>
    );
  if (!canIsolate) return null;
  return (
    <div className="space-y-2 rounded-md border p-4 text-sm">
      <h3 className="font-semibold">Isolate this PC</h3>
      <p className="text-muted-foreground">
        If you think this PC is infected or it was stolen, cut it off from everything except SentinelOS. You can still scan it and release it from here. It uses Windows Firewall policy, so local rules can&apos;t get around it. If it would lose contact with SentinelOS, it undoes itself straight away.
      </p>
      {pending === "isolate-device" ? (
        <p className="text-muted-foreground">Isolating...</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="iso-hours" className="text-muted-foreground">
            Release automatically
          </label>
          <Select id="iso-hours" value={hours} onChange={(e) => setHours(e.target.value)}>
            <option value="0">Never (I&apos;ll release it)</option>
            <option value="4">After 4 hours</option>
            <option value="24">After 24 hours</option>
            <option value="72">After 3 days</option>
          </Select>
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => run("isolate-device", hours === "0" ? {} : { Hours: hours }, `Isolate ${hostname} from the network? The person using it loses internet and file shares until you release it.`)}>
            {busy ? "Sending..." : "Isolate"}
          </Button>
        </div>
      )}
      {msg && <p className={msg.ok ? "text-ok" : "text-crit"}>{msg.text}</p>}
    </div>
  );
}

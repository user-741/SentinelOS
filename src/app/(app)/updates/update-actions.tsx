"use client";

import { confirmDialog } from "@/components/confirm";
import { useRefresh } from "@/lib/use-refresh";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button, Label, Select } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";

/** Action bar for the Updates table. Reads the ticked rows from the surrounding form. */
export function UpdateActions({ pageCount, matchingIds }: { pageCount: number; matchingIds: string[] }) {
  const { refresh } = useRefresh();
  const [scope, setScope] = useState("Security");
  const [restart, setRestart] = useState("Never");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [allMatching, setAllMatching] = useState(false);

  const selected = () => {
    if (allMatching) return matchingIds;
    const form = document.getElementById("updates-form") as HTMLFormElement | null;
    return form ? new FormData(form).getAll("deviceId").map(String) : [];
  };

  async function run(action: "scan" | "install") {
    const ids = selected();
    if (ids.length === 0) return setMsg({ ok: false, text: "Tick at least one PC first." });
    if (action === "install") {
      const what = scope === "All" ? "all available updates" : scope === "SecurityAndCritical" ? "security and critical updates" : "security updates";
      const rs = restart === "IfNeeded" ? " PCs that need it will restart after a 10-minute warning." : " PCs won't be restarted.";
      if (!await confirmDialog(`Install ${what} on ${ids.length} PC${ids.length === 1 ? "" : "s"}?${rs}`)) return;
    }
    setBusy(true);
    setMsg(null);
    const r = await apiRequest<{ queued: number; skipped: string[] }>("/api/updates", "POST", { action, deviceIds: ids, scope, restart, confirm: action === "install" });
    if (!r.ok) {
      setBusy(false);
      return setMsg({ ok: false, text: r.error });
    }
    const verb = action === "scan" ? "Checking" : "Installing on";
    setMsg({ ok: true, text: `${verb} ${r.data.queued} PC${r.data.queued === 1 ? "" : "s"}. Results appear here when each PC reports back (usually within a few minutes).${r.data.skipped.length ? ` Skipped ${r.data.skipped.length} without an agent.` : ""}` });
    await refresh();
    setBusy(false);
  }

  function selectAll(on: boolean) {
    document.querySelectorAll<HTMLInputElement>('#updates-form input[name="deviceId"]').forEach((c) => (c.checked = on));
    if (!on) setAllMatching(false);
  }

  return (
    <div className="space-y-2 border-b px-4 py-3">
      <div className="flex flex-wrap items-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => selectAll(true)}>
          Select this page ({pageCount})
        </Button>
        {matchingIds.length > pageCount && (
          <Button type="button" variant={allMatching ? "secondary" : "ghost"} size="sm" aria-pressed={allMatching} onClick={() => { selectAll(true); setAllMatching(!allMatching); }}>
            {allMatching ? `All ${matchingIds.length} matching PCs selected` : `Select all ${matchingIds.length} matching`}
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={() => selectAll(false)}>
          Clear
        </Button>
        <span className="mx-1 hidden h-6 w-px bg-border sm:block" />
        <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => run("scan")}>
          {busy && <Loader2 className="animate-spin" />}
          Check for updates
        </Button>
        <div className="flex flex-col gap-1">
          <Label htmlFor="upd-scope" className="text-xs">
            Install
          </Label>
          <Select id="upd-scope" value={scope} onChange={(e) => setScope(e.target.value)} className="h-8 text-xs">
            <option value="Security">Security updates</option>
            <option value="SecurityAndCritical">Security and critical updates</option>
            <option value="All">All updates (not feature upgrades)</option>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="upd-restart" className="text-xs">
            Restart
          </Label>
          <Select id="upd-restart" value={restart} onChange={(e) => setRestart(e.target.value)} className="h-8 text-xs">
            <option value="Never">Don&apos;t restart</option>
            <option value="IfNeeded">Restart if needed (10-minute warning)</option>
          </Select>
        </div>
        <Button type="button" size="sm" disabled={busy} onClick={() => run("install")}>
          Install on selected
        </Button>
      </div>
      {msg && (
        <p role="status" className={msg.ok ? "text-sm text-ok" : "text-sm text-crit"}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

/** Buttons for one device (on its Security tab). */
export function DeviceUpdateButtons({ deviceId, hasSecurity }: { deviceId: string; hasSecurity: boolean }) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function run(body: Record<string, unknown>, confirmText?: string) {
    if (confirmText && !await confirmDialog(confirmText)) return;
    setBusy(true);
    setMsg(null);
    const r = await apiRequest("/api/updates", "POST", { deviceIds: [deviceId], ...body });
    if (!r.ok) {
      setBusy(false);
      return setMsg({ ok: false, text: r.error });
    }
    setMsg({ ok: true, text: body.action === "scan" ? "Checking. Results appear here in a few minutes." : "Installing in the background. This page shows the result when it's done." });
    await refresh();
    setBusy(false);
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ action: "scan" })}>
          Check now
        </Button>
        <Button
          size="sm"
          disabled={busy || !hasSecurity}
          onClick={() => run({ action: "install", scope: "Security", restart: "Never", confirm: true }, "Install the missing security updates on this PC now? It won't restart on its own; you'll see if a restart is needed.")}
        >
          Install security updates
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => run({ action: "install", scope: "All", restart: "IfNeeded", confirm: true }, "Install all available updates on this PC and restart it if needed? The user gets a 10-minute warning before the restart.")}
        >
          Install all and restart if needed
        </Button>
      </div>
      {msg && (
        <p role="status" className={msg.ok ? "text-sm text-ok" : "text-sm text-crit"}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

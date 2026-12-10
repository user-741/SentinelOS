"use client";

import { useRefresh } from "@/lib/use-refresh";

import { useState } from "react";
import { Button } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";

export function SecurityActions() {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function run(action: string, text: string) {
    if (!window.confirm(text)) return;
    setBusy(true);
    setMsg(null);
    const r = await apiRequest<{ queued: number }>("/api/security/actions", "POST", { action, all: true, confirm: true });
    if (!r.ok) {
      setBusy(false);
      return setMsg({ ok: false, text: r.error });
    }
    setMsg({ ok: true, text: `Started on ${r.data.queued} PCs. Results arrive as each one finishes.` });
    await refresh();
    setBusy(false);
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => run("update-definitions", "Update Microsoft Defender definitions on every PC?")}>
          Update definitions everywhere
        </Button>
        <Button disabled={busy} onClick={() => run("quick-scan", "Run a Microsoft Defender quick scan on every PC? It takes 5 to 15 minutes each and runs in the background.")}>
          Quick scan every PC
        </Button>
      </div>
      {msg && (
        <p role="status" className={msg.ok ? "text-xs text-ok" : "text-xs text-crit"}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

export function ApprovedTools({ tools, approved, canEdit }: { tools: { id: string; name: string }[]; approved: string[]; canEdit: boolean }) {
  const { refresh } = useRefresh();
  const [set, setSet] = useState(new Set(approved));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Tick the tools your team uses on purpose. The others raise an alert when they appear on a PC.</p>
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        {tools.map((t) => (
          <label key={t.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={set.has(t.id)}
              onChange={(e) => {
                const n = new Set(set);
                if (e.target.checked) n.add(t.id);
                else n.delete(t.id);
                setSet(n);
              }}
            />
            {t.name}
          </label>
        ))}
      </div>
      {canEdit && (
        <Button
          size="sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await apiRequest("/api/security/approved-tools", "PUT", { tools: [...set] });
            if (r.ok) await refresh();
            setBusy(false);
            setMsg(r.ok ? "Saved." : r.error);
          }}
        >
          Save
        </Button>
      )}
      {msg && <p role="status" className="text-xs text-muted-foreground">{msg}</p>}
    </div>
  );
}

"use client";

import { confirmDialog } from "@/components/confirm";
import { useRefresh } from "@/lib/use-refresh";

import { useState } from "react";
import { Button, Input, Select } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";

export function SecurityActions() {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function run(action: string, text: string) {
    if (!await confirmDialog(text)) return;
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

/* ---------- Protection: safe DNS, blocked websites, blocked apps ---------- */

export function ProtectTools({ canRun }: { canRun: boolean }) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [level, setLevel] = useState("security");
  const [sites, setSites] = useState("");
  const [apps, setApps] = useState("");
  const [mode, setMode] = useState("audit");
  async function run(action: string, parameters: Record<string, string>, confirmText: string) {
    if (!await confirmDialog(confirmText)) return;
    setBusy(action);
    setMsg(null);
    const r = await apiRequest<{ queued: number }>("/api/security/actions", "POST", { action, parameters, all: true, confirm: true });
    if (r.ok) {
      setMsg({ ok: true, text: `Sent to ${r.data.queued} Windows PCs. Results appear below as each one finishes.` });
      await refresh();
    } else setMsg({ ok: false, text: r.error });
    setBusy(null);
  }
  const list = (s: string) => s.split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean).join(",");
  if (!canRun) return <p className="text-sm text-muted-foreground">Technicians and administrators can change these.</p>;
  return (
    <div className="space-y-5 text-sm">
      <section className="space-y-2">
        <h3 className="font-semibold">Safe browsing DNS</h3>
        <p className="text-muted-foreground">Uses Cloudflare&apos;s free filtering DNS on each PC. Domain-joined PCs are skipped (set filtering on your DNS server instead).</p>
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="What to block" value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="security">Block malware and phishing</option>
            <option value="family">Also block adult sites</option>
            <option value="off">Turn off (use the network&apos;s DNS)</option>
          </Select>
          <Button size="sm" disabled={!!busy} onClick={() => run("safe-dns", { Level: level }, level === "off" ? "Turn safe browsing DNS off on every Windows PC?" : "Turn on safe browsing DNS on every Windows PC that isn't domain-joined?")}>
            {busy === "safe-dns" ? "Sending..." : "Apply to every PC"}
          </Button>
        </div>
      </section>
      <section className="space-y-2 border-t pt-4">
        <h3 className="font-semibold">Blocked websites</h3>
        <p className="text-muted-foreground">One per line or separated by commas. Their www. address is blocked too, and browser secure DNS is switched off so browsers can&apos;t get around the block. Browsers that are already open need closing and opening again. This replaces the previous list; leave it empty to unblock everything.</p>
        <textarea aria-label="Websites to block" rows={3} value={sites} onChange={(e) => setSites(e.target.value)} placeholder={"games.example\nstreaming.example"} className="w-full max-w-lg rounded-md border border-input bg-background px-3 py-2 font-mono text-xs placeholder:text-muted-foreground" />
        <Button size="sm" disabled={!!busy} onClick={() => run("block-sites", { Sites: list(sites) || "none" }, list(sites) ? `Block ${list(sites).split(",").length} website(s) on every Windows PC?` : "Remove all websites SentinelOS blocks on every Windows PC?")}>
          {busy === "block-sites" ? "Sending..." : list(sites) ? "Block on every PC" : "Unblock all on every PC"}
        </Button>
      </section>
      <section className="space-y-2 border-t pt-4">
        <h3 className="font-semibold">Blocked apps</h3>
        <p className="text-muted-foreground">
          Program file names, like anydesk.exe. Start with <strong>Record only</strong>, run the report, and switch to <strong>Block</strong> once you&apos;re sure nothing needed is caught. Everything else keeps working.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="Programs to block" className="w-80 font-mono text-xs" value={apps} onChange={(e) => setApps(e.target.value)} placeholder="anydesk.exe, teamviewer.exe" />
          <Select aria-label="Mode" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="audit">Record only (audit)</option>
            <option value="enforce">Block</option>
          </Select>
          <Button size="sm" disabled={!!busy || !list(apps)} onClick={() => run("block-apps", { Apps: list(apps), Mode: mode }, mode === "audit" ? "Start recording when these apps run, on every Windows PC? Nothing is blocked yet." : "Block these apps on every Windows PC? People won't be able to open them.")}>
            {busy === "block-apps" ? "Sending..." : "Apply to every PC"}
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => run("app-report", {}, "Collect the app blocking report from every Windows PC?")}>
            {busy === "app-report" ? "Sending..." : "Get the report"}
          </Button>
          <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => run("clear-apps", {}, "Stop blocking apps on every Windows PC?")}>
            {busy === "clear-apps" ? "Sending..." : "Stop blocking apps"}
          </Button>
        </div>
      </section>
      {msg && (
        <p role="status" className={msg.ok ? "text-ok" : "text-crit"}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

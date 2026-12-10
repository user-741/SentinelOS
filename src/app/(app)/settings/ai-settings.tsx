"use client";

import { useState } from "react";
import { Button, Input, Label, Select } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";
import { useRefresh } from "@/lib/use-refresh";

export function AiSettings({ initial }: { initial: { enabled: boolean; url: string; model: string } | null }) {
  const { refresh } = useRefresh();
  const [v, setV] = useState(initial ?? { enabled: false, url: "http://127.0.0.1:11434", model: "" });
  const [models, setModels] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <form
      className="space-y-3 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy("save");
        setMsg(null);
        const r = await apiRequest("/api/settings/ai", "PUT", v);
        if (r.ok) await refresh();
        setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
        setBusy(null);
      }}
    >
      <p className="text-muted-foreground">
        Explain alerts, summarise a PC&apos;s health and draft ticket replies with an AI model running on your own computer or server through{" "}
        <a href="https://ollama.com" target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
          Ollama
        </a>{" "}
        (free). Nothing is sent to any other company. It only explains and drafts: a person always decides and sends.
      </p>
      <p className="text-xs text-muted-foreground">To set it up: install Ollama, then run a command like &quot;ollama pull llama3.2&quot; on that computer. A model needs about 4 to 8 GB of free memory.</p>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} /> Turn on the AI assistant
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="ai-url">Ollama address</Label>
          <Input id="ai-url" value={v.url} onChange={(e) => setV({ ...v, url: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ai-model">Model</Label>
          {models && models.length ? (
            <Select id="ai-model" className="w-full" value={v.model} onChange={(e) => setV({ ...v, model: e.target.value })}>
              <option value="">Choose...</option>
              {models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
          ) : (
            <Input id="ai-model" value={v.model} placeholder="llama3.2" onChange={(e) => setV({ ...v, model: e.target.value })} />
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={!!busy || (v.enabled && !v.model)}>
          {busy === "save" ? "Saving..." : "Save"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!!busy}
          onClick={async () => {
            setBusy("test");
            setMsg(null);
            const r = await apiRequest<{ models: string[]; private: boolean }>("/api/settings/ai/test", "POST", { url: v.url });
            if (r.ok) {
              setModels(r.data.models);
              setMsg({
                ok: r.data.models.length > 0,
                text: r.data.models.length
                  ? `Connected. ${r.data.models.length} model${r.data.models.length === 1 ? "" : "s"} installed.${r.data.private ? "" : " Note: that address isn't on this computer or your private network, so PC and ticket details would leave your network."}`
                  : "Connected, but no models are installed. Run: ollama pull llama3.2",
              });
            } else setMsg({ ok: false, text: r.error });
            setBusy(null);
          }}
        >
          {busy === "test" ? "Connecting..." : "Test and list models"}
        </Button>
        <span role="status" aria-live="polite" className={msg?.ok ? "text-ok" : "text-crit"}>
          {msg?.text ?? ""}
        </span>
      </div>
    </form>
  );
}

"use client";

import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { CopyButton } from "@/components/copy-button";
import { apiRequest } from "@/lib/client-api";

const LABEL = { alert: "Explain this alert", device: "Summarise this PC", ticket: "Draft a reply" } as const;
const NOTE = {
  alert: "Check it against the facts before acting.",
  device: "Check it against the facts before acting.",
  ticket: "A draft only: read and edit it, then paste it into Reply. Nothing is sent.",
} as const;

/** Asks the local AI model (Ollama) to explain or draft. Shown only when the assistant is on. */
export function AskAi({ kind, id }: { kind: keyof typeof LABEL; id: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [r, setR] = useState<{ text: string; model: string } | null>(null);
  return (
    <div className="space-y-2 text-sm">
      <Button
        size="sm"
        variant="secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await apiRequest<{ text: string; model: string }>("/api/ai", "POST", { kind, id });
          if (res.ok) setR(res.data);
          else setError(res.error);
          setBusy(false);
        }}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
        {busy ? "Thinking... (can take a minute)" : r ? "Ask again" : LABEL[kind]}
      </Button>
      {error && (
        <p role="alert" className="text-crit">
          {error}
        </p>
      )}
      {r && (
        <div className="space-y-2 rounded-md border bg-surface p-3" aria-live="polite">
          <p className="whitespace-pre-wrap">{r.text}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>
              Written by {r.model} on your own Ollama server. {NOTE[kind]}
            </span>
            {kind === "ticket" && <CopyButton text={r.text} label="Copy draft" />}
          </div>
        </div>
      )}
    </div>
  );
}

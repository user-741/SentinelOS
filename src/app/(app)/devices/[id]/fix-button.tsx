"use client";

import { confirmDialog } from "@/components/confirm";
import { useRefresh } from "@/lib/use-refresh";

import { useState } from "react";
import { Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";

/** Runs one approved fix on a device, after confirming what it will change. */
export function FixButton({ deviceId, templateKey, name, confirmText, parameters, label = "Run", variant = "secondary" }: { deviceId: string; templateKey: string; name: string; confirmText?: string; parameters?: Record<string, string>; label?: string; variant?: "secondary" | "default" | "destructive" }) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant={variant}
        disabled={busy}
        onClick={async () => {
          if (confirmText && !await confirmDialog(`${name}\n\n${confirmText}\n\nRun it now?`)) return;
          setBusy(true);
          setError(null);
          const r = await apiRequest(`/api/devices/${deviceId}/commands`, "POST", { templateKey, parameters: parameters ?? {}, confirm: true });
          if (!r.ok) {
            setBusy(false);
            return setError(r.error);
          }
          await refresh();
          setBusy(false);
        }}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Play />}
        {label}
      </Button>
      {error && (
        <span role="alert" className="max-w-[260px] text-right text-xs text-crit">
          {error}
        </span>
      )}
    </div>
  );
}

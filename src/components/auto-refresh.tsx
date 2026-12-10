"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useRefresh } from "@/lib/use-refresh";
import { cn } from "@/lib/utils";

/** Re-fetches the page's data on an interval while the window is visible, and on click. */
export function AutoRefresh({ seconds = 30, generatedAt }: { seconds?: number; generatedAt: string }) {
  const { refresh: reload, refreshing } = useRefresh();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const refresh = setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, seconds * 1000);
    return () => {
      clearInterval(tick);
      clearInterval(refresh);
    };
  }, [reload, seconds]);

  const age = Math.max(0, Math.round((now - new Date(generatedAt).getTime()) / 1000));
  return (
    <button
      onClick={() => void reload()}
      disabled={refreshing}
      className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground disabled:cursor-wait"
      title="Refresh now"
    >
      <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} />
      {refreshing ? "Refreshing..." : `Updated ${age < 5 ? "just now" : `${age}s ago`} · auto every ${seconds}s`}
    </button>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

/**
 * Re-fetches server data on an interval while the tab is visible.
 * Phase 3 replaces this with a Server-Sent Events stream.
 */
export function AutoRefresh({ seconds = 30, generatedAt }: { seconds?: number; generatedAt: string }) {
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const refresh = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => {
      clearInterval(tick);
      clearInterval(refresh);
    };
  }, [router, seconds]);

  const age = Math.max(0, Math.round((now - new Date(generatedAt).getTime()) / 1000));
  return (
    <button
      onClick={() => router.refresh()}
      className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground"
      title="Refresh now"
    >
      <RefreshCw className="size-3.5" />
      Updated {age < 5 ? "just now" : `${age}s ago`} · auto every {seconds}s
    </button>
  );
}

"use client";

import { useRefresh } from "@/lib/use-refresh";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, CheckCheck, Loader2, Ticket } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";

export function AlertActions({ alertId, status, hasTicket }: { alertId: string; status: string; hasTicket?: boolean }) {
  const router = useRouter();
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(key: string, body: Record<string, unknown>) {
    setBusy(key);
    setError(null);
    const r = await apiRequest<{ ticketId?: string }>(`/api/alerts/${alertId}`, "PATCH", body);
    if (!r.ok) {
      setBusy(null);
      return setError(r.error);
    }
    if (key === "ticket" && r.data.ticketId) return router.push(`/tickets/${r.data.ticketId}`);
    await refresh();
    setBusy(null);
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {error && <span className="text-xs text-crit">{error}</span>}
      {status === "OPEN" && (
        <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => act("ack", { status: "ACKNOWLEDGED" })} title="Mark as seen and assign it to yourself">
          {busy === "ack" ? <Loader2 className="animate-spin" /> : <Check />} Acknowledge
        </Button>
      )}
      {!hasTicket && (
        <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => act("ticket", { createTicket: true })} title="Open a helpdesk ticket for this alert">
          {busy === "ticket" ? <Loader2 className="animate-spin" /> : <Ticket />} Create ticket
        </Button>
      )}
      <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => act("resolve", { status: "RESOLVED" })} title="Close this alert. It opens again if the problem comes back.">
        {busy === "resolve" ? <Loader2 className="animate-spin" /> : <CheckCheck />} Resolve
      </Button>
    </div>
  );
}

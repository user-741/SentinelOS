"use client";

import { confirmDialog } from "@/components/confirm";
import { useState } from "react";
import { Button } from "@/components/ui/primitives";
import { CopyButton } from "@/components/copy-button";
import { apiRequest } from "@/lib/client-api";
import { useRefresh } from "@/lib/use-refresh";

export function PortalAccess({ employeeId, name, state }: { employeeId: string; name: string; state: "none" | "invited" | "active" | "off" }) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ link: string; emailed: boolean; expiresInDays: number } | null>(null);
  const first = name.split(" ")[0];
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">
        {state === "active"
          ? `${first} can sign in to the staff portal to raise and follow their own requests.`
          : state === "invited"
            ? `${first} has an invite that hasn't been used yet.`
            : state === "off"
              ? `${first}'s portal access is turned off.`
              : `Let ${first} raise and follow their own requests in the staff portal. They choose their own password from a one-time link.`}
      </p>
      {invite && (
        <div className="space-y-2 rounded-md border border-ok/30 bg-ok/10 p-3">
          <p>{invite.emailed ? `We emailed this link to ${first}. You can also send it yourself.` : `Send this link to ${first}. It works once and expires in ${invite.expiresInDays} days.`}</p>
          <code className="block break-all rounded border bg-background px-2 py-1.5 font-mono text-xs">{invite.link}</code>
          <CopyButton text={invite.link} label="Copy link" />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={state === "active" ? "secondary" : "default"}
          disabled={!!busy}
          onClick={async () => {
            setBusy("invite");
            setError(null);
            const r = await apiRequest<{ link: string; emailed: boolean; expiresInDays: number }>(`/api/employees/${employeeId}/portal`, "POST");
            if (r.ok) {
              setInvite(r.data);
              await refresh();
            } else setError(r.error);
            setBusy(null);
          }}
        >
          {busy === "invite" ? "Creating..." : state === "none" ? "Give portal access" : state === "active" ? "Send a new password link" : "Send a new invite"}
        </Button>
        {(state === "active" || state === "invited") && (
          <Button
            size="sm"
            variant="ghost"
            disabled={!!busy}
            onClick={async () => {
              if (!await confirmDialog(`Turn off ${first}'s portal access? They'll be signed out. Their requests stay.`)) return;
              setBusy("off");
              setError(null);
              const r = await apiRequest(`/api/employees/${employeeId}/portal`, "DELETE");
              if (r.ok) {
                setInvite(null);
                await refresh();
              } else setError(r.error);
              setBusy(null);
            }}
          >
            {busy === "off" ? "Turning off..." : "Turn off access"}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-crit">
          {error}
        </p>
      )}
    </div>
  );
}

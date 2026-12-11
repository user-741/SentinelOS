"use client";

import { confirmDialog } from "@/components/confirm";
import { useState } from "react";
import { Button, Input, Label, Select } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";
import { useRefresh } from "@/lib/use-refresh";

export function M365Settings({ initial, permissions }: { initial: { tenantId: string; clientId: string; cloud: string; hasSecret: boolean } | null; permissions: { name: string; why: string }[] }) {
  const { refresh } = useRefresh();
  const [v, setV] = useState({ tenantId: initial?.tenantId ?? "", clientId: initial?.clientId ?? "", clientSecret: "", cloud: initial?.cloud ?? "global" });
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const body = () => ({ ...v, clientSecret: v.clientSecret || undefined });
  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted-foreground">
        Check Microsoft 365 (Entra ID) accounts from Directory and each employee&apos;s page: blocked sign-in, licences, MFA methods and last sign-in, with fixes. SentinelOS connects as an app you create in your own tenant, with only the permissions below. It never reads or sets passwords.
      </p>
      <details className="rounded-md border p-3">
        <summary className="cursor-pointer font-medium">How to set it up (about 5 minutes)</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>In the Microsoft Entra admin centre, go to App registrations, then New registration. Name it &quot;SentinelOS&quot; and keep the defaults.</li>
          <li>Copy the Application (client) ID and the Directory (tenant) ID into the boxes here.</li>
          <li>Under API permissions, add these Microsoft Graph application permissions, then choose Grant admin consent:</li>
        </ol>
        <ul className="mt-1 space-y-0.5 pl-10">
          {permissions.map((p) => (
            <li key={p.name}>
              <span className="font-mono text-xs text-foreground">{p.name}</span> <span className="text-muted-foreground">to {p.why}</span>
            </li>
          ))}
        </ul>
        <ol start={4} className="mt-1 list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>Under Certificates &amp; secrets, create a client secret and paste its value here. Note when it expires.</li>
        </ol>
      </details>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy("save");
          setMsg(null);
          const r = await apiRequest("/api/settings/m365", "PUT", body());
          if (r.ok) {
            setV({ ...v, clientSecret: "" });
            await refresh();
          }
          setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
          setBusy(null);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="m-tenant">Directory (tenant) ID</Label>
            <Input id="m-tenant" value={v.tenantId} autoComplete="off" placeholder="00000000-0000-0000-0000-000000000000" onChange={(e) => setV({ ...v, tenantId: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="m-client">Application (client) ID</Label>
            <Input id="m-client" value={v.clientId} autoComplete="off" onChange={(e) => setV({ ...v, clientId: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="m-secret">Client secret value</Label>
            <Input id="m-secret" type="password" autoComplete="new-password" value={v.clientSecret} placeholder={initial?.hasSecret ? "Saved. Leave empty to keep it" : ""} onChange={(e) => setV({ ...v, clientSecret: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="m-cloud">Microsoft cloud</Label>
            <Select id="m-cloud" className="w-full" value={v.cloud} onChange={(e) => setV({ ...v, cloud: e.target.value })}>
              <option value="global">Worldwide</option>
              <option value="usgov">US Government (GCC High)</option>
              <option value="china">China (21Vianet)</option>
            </Select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" disabled={!!busy}>
            {busy === "save" ? "Saving..." : "Save"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!!busy || !v.tenantId || !v.clientId}
            onClick={async () => {
              setBusy("test");
              setMsg(null);
              const r = await apiRequest<{ message: string }>("/api/settings/m365/test", "POST", body());
              setMsg(r.ok ? { ok: true, text: r.data.message } : { ok: false, text: r.error });
              setBusy(null);
            }}
          >
            {busy === "test" ? "Connecting..." : "Test connection"}
          </Button>
          {initial && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!!busy}
              onClick={async () => {
                if (!await confirmDialog("Disconnect Microsoft 365? The saved secret is deleted. You can also delete the app registration in Entra ID.")) return;
                setBusy("remove");
                const r = await apiRequest("/api/settings/m365", "DELETE");
                if (r.ok) {
                  setV({ tenantId: "", clientId: "", clientSecret: "", cloud: "global" });
                  await refresh();
                }
                setMsg(r.ok ? { ok: true, text: "Disconnected." } : { ok: false, text: r.error });
                setBusy(null);
              }}
            >
              {busy === "remove" ? "Disconnecting..." : "Disconnect"}
            </Button>
          )}
          <span role="status" aria-live="polite" className={msg?.ok ? "text-ok" : "text-crit"}>
            {msg?.text ?? ""}
          </span>
        </div>
      </form>
    </div>
  );
}

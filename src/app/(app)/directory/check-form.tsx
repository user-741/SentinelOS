"use client";

import { useRefresh } from "@/lib/use-refresh";

import { useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Button, Input, Label, Select } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";

export function CheckAccountForm({ pcs, defaultUsername }: { pcs: { id: string; hostname: string; domain: string | null }[]; defaultUsername?: string }) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        setError(null);
        const r = await apiRequest(`/api/devices/${f.get("pc")}/commands`, "POST", { templateKey: "ad-check-account", parameters: { Username: String(f.get("username") ?? "").trim() } });
        if (!r.ok) {
          setBusy(false);
          return setError(r.error);
        }
        await refresh();
        setBusy(false);
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="ad-user">Sign-in name</Label>
        <Input id="ad-user" name="username" required defaultValue={defaultUsername} placeholder="jsmith" className="w-48 font-mono" pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,63}" />
      </div>
      {pcs.length > 1 ? (
        <div className="space-y-1">
          <Label htmlFor="ad-pc">Check from</Label>
          <Select id="ad-pc" name="pc" defaultValue={pcs[0].id}>
            {pcs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.hostname}
                {p.domain ? ` (${p.domain})` : ""}
              </option>
            ))}
          </Select>
        </div>
      ) : (
        <input type="hidden" name="pc" value={pcs[0]?.id} />
      )}
      <Button type="submit" disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : <Search />}
        Why can&apos;t they sign in?
      </Button>
      {error && (
        <p role="alert" className="w-full text-sm text-crit">
          {error}
        </p>
      )}
    </form>
  );
}

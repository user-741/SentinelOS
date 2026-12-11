"use client";

import { confirmDialog } from "@/components/confirm";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Badge, Button, Input, Label } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";
import type { CloudAccount, CloudAction, Reason } from "@/lib/m365-explain";

type Result = { account: CloudAccount; verdict: string; reasons: Reason[] };

const ACTION: Record<CloudAction, { label: string; confirm: (n: string) => string; done: string }> = {
  unblock: { label: "Unblock sign-in", confirm: (n) => `Unblock sign-in for ${n}?`, done: "Sign-in unblocked." },
  block: { label: "Block sign-in", confirm: (n) => `Block sign-in for ${n}? They'll be signed out of Microsoft 365 within about an hour, or at once if you also sign them out everywhere.`, done: "Sign-in blocked." },
  revoke: { label: "Sign out everywhere", confirm: (n) => `Sign ${n} out of every device and app? They'll need to sign in again.`, done: "Signed out everywhere. Apps may take up to an hour to notice." },
};

const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" }) : "Never");

export function CloudAccountCheck({ defaultUpn = "", canBlock }: { defaultUpn?: string; canBlock: boolean }) {
  const [upn, setUpn] = useState(defaultUpn);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [r, setR] = useState<Result | null>(null);

  async function check(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy("check");
    setError(null);
    setDone(null);
    const res = await apiRequest<Result>(`/api/m365/account?upn=${encodeURIComponent(upn.trim())}`, "GET");
    if (res.ok) setR(res.data);
    else {
      setR(null);
      setError(res.error);
    }
    setBusy(null);
  }

  async function act(action: CloudAction) {
    const name = r?.account.displayName || upn;
    if (!await confirmDialog(ACTION[action].confirm(name))) return;
    setBusy(action);
    setError(null);
    setDone(null);
    const res = await apiRequest<Result>("/api/m365/account", "POST", { upn: r?.account.upn ?? upn, action, confirm: true });
    if (res.ok) {
      setR(res.data);
      setDone(ACTION[action].done);
    } else setError(res.error);
    setBusy(null);
  }

  const a = r?.account;
  const fixes = [...new Set((r?.reasons ?? []).map((x) => x.fix).filter((f): f is CloudAction => !!f))].filter((f) => f !== "block" || canBlock);
  return (
    <div className="space-y-3 text-sm">
      <form onSubmit={check} className="flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1 space-y-1.5">
          <Label htmlFor="m365-upn">Microsoft 365 sign-in address</Label>
          <Input id="m365-upn" value={upn} onChange={(e) => setUpn(e.target.value)} placeholder="jane@example.com" autoComplete="off" />
        </div>
        <Button type="submit" disabled={!!busy || !upn.trim()}>
          {busy === "check" && <Loader2 className="animate-spin" />}
          {busy === "check" ? "Checking..." : "Check account"}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-crit">
          {error}
        </p>
      )}
      {r && (
        <div className="space-y-3 rounded-md border p-3" aria-live="polite">
          <p className="font-medium">{r.verdict}</p>
          {r.reasons.length > 0 && (
            <ul className="space-y-1.5">
              {r.reasons.map((x, i) => (
                <li key={i} className="flex gap-2">
                  <Badge tone={x.problem ? "crit" : "warn"}>{x.problem ? "Problem" : "Note"}</Badge>
                  <span>{x.text}</span>
                </li>
              ))}
            </ul>
          )}
          {a?.found && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
              <dt className="text-muted-foreground">Sign-in</dt>
              <dd>{a.accountEnabled ? "Allowed" : "Blocked"}</dd>
              <dt className="text-muted-foreground">Last sign-in</dt>
              <dd>{a.lastSignIn === undefined ? "Not available (needs AuditLog.Read.All and Entra ID P1)" : fmt(a.lastSignIn)}</dd>
              <dt className="text-muted-foreground">Licences</dt>
              <dd>{a.licenses ? (a.licenses.length ? a.licenses.join(", ") : "None") : "Not available"}</dd>
              <dt className="text-muted-foreground">MFA methods</dt>
              <dd>{a.mfaMethods ? (a.mfaMethods.length ? a.mfaMethods.join(", ") : "None set up") : "Not available (needs UserAuthenticationMethod.Read.All)"}</dd>
              <dt className="text-muted-foreground">Password last changed</dt>
              <dd>
                {fmt(a.lastPasswordChange)}
                {a.passwordNeverExpires ? " (set to never expire)" : ""}
              </dd>
              <dt className="text-muted-foreground">Comes from</dt>
              <dd>{a.onPremisesSyncEnabled ? "Your Active Directory (synced)" : "Microsoft 365 only"}</dd>
            </dl>
          )}
          {a?.found && (
            <div className="flex flex-wrap gap-2 border-t pt-3">
              {fixes.map((f) => (
                <Button key={f} size="sm" disabled={!!busy} onClick={() => act(f)}>
                  {busy === f ? "Working..." : ACTION[f].label}
                </Button>
              ))}
              {!fixes.includes("revoke") && (
                <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => act("revoke")}>
                  {busy === "revoke" ? "Working..." : ACTION.revoke.label}
                </Button>
              )}
              {canBlock && a.accountEnabled && !a.onPremisesSyncEnabled && !fixes.includes("block") && (
                <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => act("block")}>
                  {busy === "block" ? "Working..." : ACTION.block.label}
                </Button>
              )}
              {!a.accountEnabled && !a.onPremisesSyncEnabled && !fixes.includes("unblock") && (
                <Button size="sm" disabled={!!busy} onClick={() => act("unblock")}>
                  {busy === "unblock" ? "Working..." : ACTION.unblock.label}
                </Button>
              )}
            </div>
          )}
          {done && (
            <p role="status" className="text-ok">
              {done}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

import { relativeTime } from "@/lib/format";
import { explainAccount, parseAdAccount, parseFixResult, RESULT_TEXT } from "@/lib/fix-result";
import { Badge } from "@/components/ui/primitives";
import { FixButton } from "@/app/(app)/devices/[id]/fix-button";

type Exec = { id: string; status: string; stdout: string | null; stderr: string | null; createdAt: Date; completedAt: Date | null; deviceId: string; parameters: unknown; device: { hostname: string } };

/** The answer to "why can't they sign in?", with the fixes that apply. */
export function AccountCheck({ run, canAct, canDisable, followUps }: { run: Exec; canAct: boolean; canDisable: boolean; followUps: Exec[] }) {
  const username = String((run.parameters as { Username?: string } | null)?.Username ?? "");
  const pending = ["QUEUED", "DISPATCHED", "RUNNING"].includes(run.status);
  const acct = run.status === "SUCCEEDED" ? parseAdAccount(run.stdout) : null;
  const ex = acct ? explainAccount(acct) : null;
  return (
    <div className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="font-mono text-sm text-foreground">{username}</span>
        <span>checked on {run.device.hostname}, {relativeTime(run.completedAt ?? run.createdAt)}</span>
        {pending && <Badge tone="info">Checking</Badge>}
      </div>
      {!pending && !acct && <p className="text-sm text-crit">{(run.stderr ?? "").split(/\r?\n/).find((l) => l.trim()) ?? "The check didn't finish."}</p>}
      {ex && (
        <>
          <p className="text-sm font-medium">{ex.verdict}</p>
          {ex.reasons.length > 0 && (
            <ul className="space-y-1 text-sm">
              {ex.reasons.map((r) => (
                <li key={r.text} className="flex flex-wrap items-start justify-between gap-2">
                  <span className={r.problem ? "text-crit" : "text-muted-foreground"}>{r.text}</span>
                  {r.fix && canAct && (
                    <FixButton
                      deviceId={run.deviceId}
                      templateKey={r.fix}
                      parameters={{ Username: username }}
                      name={r.fix === "ad-unlock-account" ? `Unlock ${username}` : r.fix === "ad-enable-account" ? `Enable ${username}` : `Make ${username} change their password`}
                      confirmText="The domain controller is changed, and the result is checked afterwards."
                      label={r.fix === "ad-unlock-account" ? "Unlock" : r.fix === "ad-enable-account" ? "Enable" : "Require new password"}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {acct?.found && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {acct.department && <span>{acct.department}</span>}
              {acct.title && <span>· {acct.title}</span>}
              {acct.ou && <span className="font-mono">· {acct.ou}</span>}
              {canDisable && acct.enabled && (
                <span className="ml-auto">
                  <FixButton deviceId={run.deviceId} templateKey="ad-disable-account" parameters={{ Username: username }} name={`Disable ${username}`} confirmText="They won't be able to sign in anywhere on the domain. Use this when someone leaves or an account is compromised." label="Disable account" variant="destructive" />
                </span>
              )}
            </div>
          )}
        </>
      )}
      {followUps.map((f) => {
        const res = f.status === "SUCCEEDED" ? parseFixResult(f.stdout) : null;
        return (
          <p key={f.id} className="text-xs">
            {res ? <Badge tone={RESULT_TEXT[res.result].tone}>{RESULT_TEXT[res.result].label}</Badge> : <Badge tone="info">{f.status === "FAILED" ? "Failed" : "Running"}</Badge>} <span className="text-muted-foreground">{res?.summary ?? (f.stderr ?? "").split(/\r?\n/)[0]}</span>
          </p>
        );
      })}
    </div>
  );
}

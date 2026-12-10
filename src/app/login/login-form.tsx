"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button, Input, Label } from "@/components/ui/primitives";

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // After a correct password on an account with two-step sign-in, ask for the code.
  const [step, setStep] = useState<"password" | "code">("password");
  const [useRecovery, setUseRecovery] = useState(false);
  const creds = useRef<{ email: string; password: string }>({ email: "", password: "" });

  async function send(extra: Record<string, string>) {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...creds.current, ...extra }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.mfaRequired) {
        setStep("code");
        return;
      }
      if (!res.ok) {
        if (body.mfaRequired) setStep("code");
        else if (step === "code") setStep("password");
        setError(body.error ?? "Sign-in failed");
        return;
      }
      creds.current = { email: "", password: "" };
      const left = typeof body.recoveryCodesLeft === "number" ? body.recoveryCodesLeft : null;
      router.replace(body.portal ? "/portal" : left !== null ? `/settings?recovery=${left}#two-step` : "/");
      router.refresh();
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  function onPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    creds.current = { email: String(form.get("email") ?? ""), password: String(form.get("password") ?? "") };
    void send({});
  }

  function onCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get("code") ?? "");
    void send(useRecovery ? { recoveryCode: value } : { code: value });
  }

  const errorBox = error && (
    <p role="alert" className="rounded-md border border-crit/30 bg-crit/10 px-3 py-2 text-sm text-crit">
      {error}
    </p>
  );

  if (step === "code")
    return (
      <form key={useRecovery ? "rc" : "code"} onSubmit={onCode} className="space-y-4 rounded-lg border bg-surface p-5">
        <div className="space-y-1.5">
          <Label htmlFor="code">{useRecovery ? "Recovery code" : "Code from your authenticator app"}</Label>
          <Input
            id="code"
            name="code"
            autoFocus
            required
            autoComplete="one-time-code"
            inputMode={useRecovery ? "text" : "numeric"}
            pattern={useRecovery ? undefined : "[0-9 ]{6,7}"}
            maxLength={useRecovery ? 20 : 7}
            placeholder={useRecovery ? "xxxxx-xxxxx" : "123456"}
            className="font-mono tracking-widest"
          />
          <p className="text-xs text-muted-foreground">
            {useRecovery ? "Each recovery code works once." : "Open the authenticator app on your phone and enter the 6-digit code for SentinelOS."}
          </p>
        </div>
        {errorBox}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading && <Loader2 className="animate-spin" />}
          Verify
        </Button>
        <div className="flex justify-between text-xs">
          <button type="button" className="text-primary underline underline-offset-2" onClick={() => { setUseRecovery(!useRecovery); setError(null); }}>
            {useRecovery ? "Use a code from the app" : "Use a recovery code"}
          </button>
          <button type="button" className="text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => { setStep("password"); setUseRecovery(false); setError(null); creds.current = { email: "", password: "" }; }}>
            Back
          </button>
        </div>
      </form>
    );

  return (
    <form onSubmit={onPassword} className="space-y-4 rounded-lg border bg-surface p-5">
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus defaultValue={creds.current.email} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      {errorBox}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading && <Loader2 className="animate-spin" />}
        Sign in
      </Button>
    </form>
  );
}

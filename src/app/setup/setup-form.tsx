"use client";

import { useRefresh } from "@/lib/use-refresh";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button, Input, Label } from "@/components/ui/primitives";
import { apiRequest } from "@/lib/client-api";

export function SetupForm({ rules }: { rules: string }) {
  const router = useRouter();
  const { refresh } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("password") !== f.get("confirm")) return setError("Passwords do not match");
    setBusy(true);
    setError(null);
    const r = await apiRequest("/api/setup", "POST", { name: f.get("name"), email: f.get("email"), password: f.get("password") });
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    router.replace("/");
    await refresh();
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-lg border bg-surface p-5">
      <div className="space-y-1.5">
        <Label htmlFor="name">Your name</Label>
        <Input id="name" name="name" required maxLength={120} autoFocus autoComplete="name" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" required autoComplete="username" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" required minLength={12} autoComplete="new-password" />
        <p className="text-xs text-muted-foreground">{rules}</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="confirm">Confirm password</Label>
        <Input id="confirm" name="confirm" type="password" required minLength={12} autoComplete="new-password" />
      </div>
      {error && (
        <p role="alert" className="rounded-md border border-crit/30 bg-crit/10 px-3 py-2 text-sm text-crit">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy && <Loader2 className="animate-spin" />}
        Create administrator
      </Button>
    </form>
  );
}

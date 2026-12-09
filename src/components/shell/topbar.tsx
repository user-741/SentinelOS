"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FlaskConical, LogOut, Server } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { InstallAppButton } from "@/components/pwa";

export function Topbar({
  user,
  scope,
  demoMode,
}: {
  user: { name: string; email: string; role: string };
  scope: "production" | "simulated";
  demoMode: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function setScope(next: "production" | "simulated") {
    setError(null);
    const res = await fetch("/api/scope", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scope: next }) });
    if (!res.ok) return setError("Could not switch environment");
    start(() => router.refresh());
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  return (
    <header className="flex h-14 items-center justify-between gap-4 border-b bg-surface/60 px-4 backdrop-blur lg:px-6">
      <div className="flex items-center gap-3">
        {demoMode && (
          <div className="flex items-center rounded-md border bg-background p-0.5 text-xs" role="group" aria-label="Data environment">
            {(["production", "simulated"] as const).map((s) => (
              <button
                key={s}
                disabled={pending}
                onClick={() => scope !== s && setScope(s)}
                aria-pressed={scope === s}
                className={cn(
                  "flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors",
                  scope === s ? (s === "simulated" ? "bg-maint/15 text-maint" : "bg-accent text-foreground") : "text-muted-foreground hover:text-foreground"
                )}
              >
                {s === "production" ? <Server className="size-3.5" /> : <FlaskConical className="size-3.5" />}
                {s === "production" ? "Production" : "Simulated"}
              </button>
            ))}
          </div>
        )}
        {error && <span className="text-xs text-crit">{error}</span>}
      </div>
      <div className="flex items-center gap-3">
        <InstallAppButton />
        <div className="hidden text-right leading-tight sm:block">
          <div className="text-sm font-medium">{user.name}</div>
          <div className="text-[11px] text-muted-foreground">
            {user.email} · {user.role.charAt(0) + user.role.slice(1).toLowerCase()}
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={logout} aria-label="Sign out" title="Sign out">
          <LogOut />
        </Button>
      </div>
    </header>
  );
}

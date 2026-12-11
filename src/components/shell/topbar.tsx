"use client";

import Link from "next/link";
import { useState } from "react";
import { Loader2, LogOut } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { InstallAppButton } from "@/components/pwa";
import { AddDeviceButton } from "@/components/add-device";
import { Wordmark } from "@/components/brand";
import { ThemeToggle } from "@/components/shell/theme-toggle";

const ROLE: Record<string, string> = { ADMIN: "Administrator", TECHNICIAN: "Technician", VIEWER: "Viewer", STAFF: "Staff" };

export function Topbar({ user, canEnroll }: { user: { name: string; email: string; role: string }; canEnroll: boolean }) {
  const [leaving, setLeaving] = useState(false);

  async function logout() {
    setLeaving(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    // A full page load clears every cached screen, so nothing from this session can be seen after signing out.
    window.location.replace("/login");
  }

  return (
    <header className="flex h-14 items-center justify-between gap-4 border-b bg-surface px-4 lg:px-6">
      <Link href="/" className="lg:hidden" aria-label="SentinelOS overview">
        <Wordmark />
      </Link>
      <div className="hidden lg:block" />
      <div className="flex items-center gap-1.5">
        <InstallAppButton />
        {canEnroll && <AddDeviceButton />}
        <span className="mx-1.5 hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
        <ThemeToggle />
        <div className="hidden px-1.5 text-right leading-tight sm:block" title={user.email}>
          <div className="text-[13px] font-medium">{user.name}</div>
          <div className="text-[11.5px] text-muted-foreground">{ROLE[user.role] ?? user.role}</div>
        </div>
        <Button variant="ghost" size="icon" onClick={logout} disabled={leaving} aria-label="Sign out" title="Sign out">
          {leaving ? <Loader2 className="animate-spin" /> : <LogOut />}
        </Button>
      </div>
    </header>
  );
}

/** A plain "Sign out" link, for screens without the top bar. */
export function SignOutLink() {
  return (
    <button
      type="button"
      className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
      onClick={async () => {
        await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
        window.location.replace("/login");
      }}
    >
      Sign out
    </button>
  );
}

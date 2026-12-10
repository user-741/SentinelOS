"use client";

import Link from "next/link";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { CircleHelp, LogOut } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { InstallAppButton } from "@/components/pwa";
import { AddDeviceButton } from "@/components/add-device";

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
      <div className="flex items-center gap-2">{canEnroll && <AddDeviceButton />}</div>
      <div className="flex items-center gap-3">
        <InstallAppButton />
        <Button asChild variant="ghost" size="sm">
          <Link href="/help">
            <CircleHelp /> Help
          </Link>
        </Button>
        <div className="hidden text-right leading-tight sm:block">
          <div className="text-sm font-medium">{user.name}</div>
          <div className="text-[11px] text-muted-foreground">
            {user.email} · {user.role.charAt(0) + user.role.slice(1).toLowerCase()}
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={logout} disabled={leaving} aria-label="Sign out" title="Sign out">
          {leaving ? <Loader2 className="animate-spin" /> : <LogOut />}
        </Button>
      </div>
    </header>
  );
}

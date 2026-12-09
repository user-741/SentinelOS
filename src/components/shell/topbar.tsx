"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleHelp, LogOut } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { InstallAppButton } from "@/components/pwa";
import { AddDeviceButton } from "@/components/add-device";

export function Topbar({ user, canEnroll }: { user: { name: string; email: string; role: string }; canEnroll: boolean }) {
  const router = useRouter();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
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
        <Button variant="ghost" size="icon" onClick={logout} aria-label="Sign out" title="Sign out">
          <LogOut />
        </Button>
      </div>
    </header>
  );
}

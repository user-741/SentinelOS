"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AppWindow, Bell, CircleHelp, LayoutDashboard, MonitorSmartphone, RefreshCw, ScrollText, Settings, ShieldCheck, Ticket, Users, Workflow } from "lucide-react";
import { cn } from "@/lib/utils";
import { APP_VERSION } from "@/lib/version";

type NavItem = { href: string; label: string; icon: React.ComponentType<{ className?: string }>; adminOnly?: boolean; roles?: string[] };

const NAV: NavItem[] = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/devices", label: "Devices", icon: MonitorSmartphone },
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/tickets", label: "Tickets", icon: Ticket },
  { href: "/updates", label: "Updates", icon: RefreshCw },
  { href: "/software", label: "Software", icon: AppWindow },
  { href: "/automation", label: "Automation", icon: Workflow, roles: ["ADMIN", "TECHNICIAN"] },
  { href: "/employees", label: "Employees", icon: Users },
  { href: "/audit", label: "Audit Logs", icon: ScrollText, adminOnly: true },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/help", label: "Help", icon: CircleHelp },
];

export function Sidebar({ role }: { role: string }) {
  const pathname = usePathname();
  return (
    <aside className="hidden w-60 shrink-0 flex-col border-r bg-surface lg:flex">
      <div className="flex h-14 items-center gap-2.5 border-b px-4">
        <div className="flex size-7 items-center justify-center rounded-md bg-primary/15 text-primary">
          <ShieldCheck className="size-4" />
        </div>
        <div className="leading-tight">
          <div className="text-sm font-semibold tracking-tight">SentinelOS</div>
          <div className="text-[11px] text-muted-foreground">IT Operations</div>
        </div>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2 scrollbar-thin" aria-label="Main">
        {NAV.filter((n) => (!n.adminOnly || role === "ADMIN") && (!n.roles || n.roles.includes(role))).map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors",
                active ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
              )}
            >
              <Icon className={cn("size-4", active && "text-primary")} />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t p-3 text-[11px] text-muted-foreground">SentinelOS v{APP_VERSION}</div>
    </aside>
  );
}

/** Compact, horizontally scrollable navigation for small screens. */
export function MobileNav({ role }: { role: string }) {
  const pathname = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto border-b bg-surface px-2 py-1.5 scrollbar-thin lg:hidden" aria-label="Main">
      {NAV.filter((n) => (!n.adminOnly || role === "ADMIN") && (!n.roles || n.roles.includes(role))).map((item) => {
        const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn("flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs", active ? "bg-accent font-medium text-foreground" : "text-muted-foreground")}
          >
            <Icon className="size-3.5" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

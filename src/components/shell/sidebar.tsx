"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  AppWindow,
  Bell,
  LayoutDashboard,
  MonitorSmartphone,
  MonitorUp,
  ScrollText,
  Settings,
  ShieldCheck,
  Ticket,
  Users,
  Workflow,
} from "lucide-react";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: React.ComponentType<{ className?: string }>; phase?: number; adminOnly?: boolean };

/** Modules arrive phase by phase. Unbuilt ones are shown but disabled so the roadmap is visible without dead pages. */
const NAV: NavItem[] = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/devices", label: "Devices", icon: MonitorSmartphone },
  { href: "/remote", label: "Remote Access", icon: MonitorUp, phase: 5 },
  { href: "/monitoring", label: "Monitoring", icon: Activity, phase: 3 },
  { href: "/alerts", label: "Alerts", icon: Bell, phase: 3 },
  { href: "/tickets", label: "Tickets", icon: Ticket, phase: 6 },
  { href: "/employees", label: "Employees", icon: Users },
  { href: "/software", label: "Software Inventory", icon: AppWindow, phase: 6 },
  { href: "/automation", label: "Automation", icon: Workflow, phase: 6 },
  { href: "/audit", label: "Audit Logs", icon: ScrollText, adminOnly: true },
  { href: "/settings", label: "Settings", icon: Settings },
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
        {NAV.filter((n) => !n.adminOnly || role === "ADMIN").map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const Icon = item.icon;
          if (item.phase)
            return (
              <div
                key={item.href}
                className="flex cursor-not-allowed items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted-foreground/50"
                title={`Arrives in Phase ${item.phase}`}
                aria-disabled
              >
                <Icon className="size-4" />
                <span className="flex-1">{item.label}</span>
                <span className="rounded border border-border px-1 text-[10px]">P{item.phase}</span>
              </div>
            );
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
      <div className="border-t p-3 text-[11px] text-muted-foreground">v0.1.0 · Phase 1</div>
    </aside>
  );
}

/** Compact, horizontally scrollable navigation for small screens. */
export function MobileNav({ role }: { role: string }) {
  const pathname = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto border-b bg-surface px-2 py-1.5 scrollbar-thin lg:hidden" aria-label="Main">
      {NAV.filter((n) => !n.phase && (!n.adminOnly || role === "ADMIN")).map((item) => {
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

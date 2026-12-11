"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AppWindow, BarChart3, Bell, CircleHelp, LayoutDashboard, MonitorSmartphone, RefreshCw, ScrollText, Settings, ShieldCheck, Ticket, UserSearch, Users, Workflow } from "lucide-react";
import { cn } from "@/lib/utils";
import { APP_VERSION } from "@/lib/version";
import { Wordmark } from "@/components/brand";

type NavItem = { href: string; label: string; icon: React.ComponentType<{ className?: string }>; adminOnly?: boolean; roles?: string[] };
type NavGroup = { label: string | null; items: NavItem[] };

/** Grouped by the job in hand: watching the fleet, helping people, making changes, running the console. */
const GROUPS: NavGroup[] = [
  {
    label: null,
    items: [{ href: "/", label: "Overview", icon: LayoutDashboard }],
  },
  {
    label: "Monitor",
    items: [
      { href: "/devices", label: "Devices", icon: MonitorSmartphone },
      { href: "/alerts", label: "Alerts", icon: Bell },
      { href: "/security", label: "Security", icon: ShieldCheck },
      { href: "/updates", label: "Updates", icon: RefreshCw },
      { href: "/software", label: "Software", icon: AppWindow },
    ],
  },
  {
    label: "Support",
    items: [
      { href: "/tickets", label: "Tickets", icon: Ticket },
      { href: "/employees", label: "Employees", icon: Users },
      { href: "/directory", label: "Directory", icon: UserSearch, roles: ["ADMIN", "TECHNICIAN"] },
    ],
  },
  {
    label: "Automate",
    items: [
      { href: "/automation", label: "Automation", icon: Workflow, roles: ["ADMIN", "TECHNICIAN"] },
      { href: "/reports", label: "Reports", icon: BarChart3, roles: ["ADMIN", "TECHNICIAN"] },
    ],
  },
  {
    label: "Admin",
    items: [
      { href: "/audit", label: "Audit log", icon: ScrollText, adminOnly: true },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

const visible = (n: NavItem, role: string) => (!n.adminOnly || role === "ADMIN") && (!n.roles || n.roles.includes(role));
const isActive = (href: string, pathname: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"));

export function Sidebar({ role, update }: { role: string; update?: { version: string; url: string } | null }) {
  const pathname = usePathname();
  return (
    <aside className="hidden w-56 shrink-0 flex-col bg-nav text-nav-foreground lg:flex">
      <Link href="/" className="flex h-14 items-center px-4 text-white" aria-label="SentinelOS overview">
        <Wordmark />
      </Link>
      <nav className="flex-1 overflow-y-auto px-2 pb-3 scrollbar-thin" aria-label="Main">
        {GROUPS.map((g, gi) => {
          const items = g.items.filter((n) => visible(n, role));
          if (!items.length) return null;
          return (
            <div key={gi} className={cn(gi > 0 && "mt-4")}>
              {g.label && <div className="px-2.5 pb-1 text-[11.5px] font-medium text-nav-foreground/70">{g.label}</div>}
              <ul className="space-y-px">
                {items.map((item) => {
                  const active = isActive(item.href, pathname);
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "relative flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13.5px] transition-colors",
                          active ? "bg-nav-active font-medium text-white" : "hover:bg-nav-active/60 hover:text-white"
                        )}
                      >
                        {active && <span aria-hidden="true" className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full bg-signal" />}
                        <Icon className={cn("size-4 shrink-0", active ? "text-white" : "text-nav-foreground/75")} />
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="border-t border-white/10 px-2 py-2">
        <Link
          href="/help"
          aria-current={isActive("/help", pathname) ? "page" : undefined}
          className={cn("flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13.5px] hover:bg-nav-active/60 hover:text-white", isActive("/help", pathname) && "bg-nav-active text-white")}
        >
          <CircleHelp className="size-4 text-nav-foreground/75" />
          Help
        </Link>
        <div className="px-2.5 pb-1 pt-2 text-[11.5px] text-nav-foreground/75">
          Version {APP_VERSION}
          {update && (
            <a href={update.url} target="_blank" rel="noreferrer" className="mt-0.5 block font-medium text-signal underline underline-offset-2">
              Version {update.version} is available
            </a>
          )}
        </div>
      </div>
    </aside>
  );
}

/** Compact, horizontally scrollable navigation for small screens. */
export function MobileNav({ role }: { role: string }) {
  const pathname = usePathname();
  const items = [...GROUPS.flatMap((g) => g.items), { href: "/help", label: "Help", icon: CircleHelp }].filter((n) => visible(n, role));
  return (
    <nav className="flex gap-1 overflow-x-auto border-b bg-surface px-2 py-1.5 scrollbar-thin lg:hidden" aria-label="Main">
      {items.map((item) => {
        const active = isActive(item.href, pathname);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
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

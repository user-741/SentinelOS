import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [
  ["/software", "Installed"],
  ["/software/library", "App library"],
  ["/software/deployments", "Deployments"],
] as const;

export function SoftwareTabs({ current }: { current: (typeof TABS)[number][0] }) {
  return (
    <nav className="mb-4 flex border-b" aria-label="Software sections">
      {TABS.map(([href, label]) => (
        <Link
          key={href}
          href={href}
          aria-current={current === href ? "page" : undefined}
          className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm", current === href ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

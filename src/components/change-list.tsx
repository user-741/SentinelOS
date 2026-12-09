import Link from "next/link";
import { AppWindow, Cog, Monitor, Network, ShieldCheck } from "lucide-react";
import { describeChange, LOOKBACK_HOURS, type ChangeCategory } from "@/lib/changes";
import { relativeTime } from "@/lib/format";
import { Badge } from "@/components/ui/primitives";

export const CATEGORY_LABEL: Record<ChangeCategory, string> = {
  SOFTWARE: "Software",
  SERVICE: "Services",
  SYSTEM: "System",
  SECURITY: "Security",
  NETWORK: "Network",
};

export function CategoryIcon({ category }: { category: ChangeCategory }) {
  const cls = "size-4 shrink-0 text-muted-foreground";
  if (category === "SOFTWARE") return <AppWindow className={cls} aria-hidden />;
  if (category === "SERVICE") return <Cog className={cls} aria-hidden />;
  if (category === "SECURITY") return <ShieldCheck className={cls} aria-hidden />;
  if (category === "NETWORK") return <Network className={cls} aria-hidden />;
  return <Monitor className={cls} aria-hidden />;
}

type Item = { id: string; category: ChangeCategory; kind: string; subject: string; before: string | null; after: string | null; detectedAt: Date; likely?: boolean };

/** Compact "What changed before this?" block shown under an alert. */
export function ChangesBeforeAlert({ changes, deviceId, detectedAt, limit = 3 }: { changes: Item[]; deviceId: string; detectedAt: Date; limit?: number }) {
  const href = `/devices/${deviceId}?tab=changes&before=${encodeURIComponent(detectedAt.toISOString())}`;
  if (changes.length === 0)
    return <div className="mt-1.5 text-xs text-muted-foreground">{`No changes recorded on this PC in the ${LOOKBACK_HOURS} hours before this started.`}</div>;
  return (
    <div className="mt-2 rounded-md border bg-background/40 px-3 py-2">
      <div className="mb-1 text-xs font-medium">{`What changed in the ${LOOKBACK_HOURS} hours before this`}</div>
      <ul className="space-y-1">
        {changes.slice(0, limit).map((c) => (
          <li key={c.id} className="flex items-center gap-2 text-xs">
            <CategoryIcon category={c.category} />
            <span className="min-w-0 truncate">{describeChange(c)}</span>
            {c.likely && <Badge tone="warn">Likely related</Badge>}
            <span className="ml-auto shrink-0 text-muted-foreground">{relativeTime(c.detectedAt)}</span>
          </li>
        ))}
      </ul>
      {changes.length > limit && (
        <Link href={href} className="mt-1 inline-block text-xs text-primary underline underline-offset-2">
          {`See all ${changes.length} changes`}
        </Link>
      )}
    </div>
  );
}

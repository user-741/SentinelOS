import { Badge } from "@/components/ui/primitives";
import { STATUS_LABEL, type EffectiveStatus, type Freshness } from "@/lib/device-status";
import { cn } from "@/lib/utils";

const TONE = { ONLINE: "ok", OFFLINE: "neutral", WARNING: "warn", CRITICAL: "crit", MAINTENANCE: "maint" } as const;
const DOT = { ONLINE: "bg-ok", OFFLINE: "bg-muted-foreground/60", WARNING: "bg-warn", CRITICAL: "bg-crit", MAINTENANCE: "bg-maint" } as const;

export function StatusBadge({ status }: { status: EffectiveStatus }) {
  return (
    <Badge tone={TONE[status]}>
      <span className={cn("size-1.5 rounded-full", DOT[status])} aria-hidden />
      {STATUS_LABEL[status]}
    </Badge>
  );
}

/** Makes it obvious whether the numbers on screen are current. */
export function FreshnessTag({ freshness }: { freshness: Freshness }) {
  if (freshness === "LIVE")
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ok" title="Checked in within the last 90 seconds">
        <span className="size-1.5 rounded-full bg-ok" aria-hidden />
        Live
      </span>
    );
  if (freshness === "STALE") return <span className="text-[11px] font-medium text-warn">Stale</span>;
  if (freshness === "NEVER") return <span className="text-[11px] text-muted-foreground">No check-in yet</span>;
  return <span className="text-[11px] text-muted-foreground">Offline</span>;
}

export function HealthScore({ score }: { score: number }) {
  const tone = score >= 80 ? "text-ok" : score >= 50 ? "text-warn" : "text-crit";
  return <span className={cn("tabular font-medium", tone)}>{score}</span>;
}

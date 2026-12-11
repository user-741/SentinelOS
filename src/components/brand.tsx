import { cn } from "@/lib/utils";

/**
 * The SentinelOS mark: two corner brackets keeping one machine (the amber square) in view.
 * Source artwork and the icon renders live in desktop/brand.
 */
export function Mark({ className, tile = false }: { className?: string; tile?: boolean }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-7 shrink-0", className)} aria-hidden="true" focusable="false">
      {tile && <rect width="64" height="64" rx="13" fill="#14243F" />}
      <path d="M14.5 30.5V14.5h16M49.5 33.5v16h-16" fill="none" stroke={tile ? "#FFFFFF" : "currentColor"} strokeWidth="7" />
      <rect x="26.5" y="26.5" width="11" height="11" fill="#F0A429" />
    </svg>
  );
}

/** Mark and name, as used in the sidebar, sign-in and portal. */
export function Wordmark({ className, tile = true, sub }: { className?: string; tile?: boolean; sub?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <Mark tile={tile} />
      <span className="leading-tight">
        <span className="block text-[15px] font-semibold">SentinelOS</span>
        {sub && <span className="block text-[11px] opacity-70">{sub}</span>}
      </span>
    </span>
  );
}

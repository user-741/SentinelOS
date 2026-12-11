"use client";

import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/primitives";

/** Copies text, falling back to a hidden text box where the Clipboard API isn't allowed. */
export async function copyText(text: string, near?: HTMLElement | null): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    // Next to the button, so a dialog's focus trap doesn't stop the text box being selected.
    (near?.parentElement ?? document.body).appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/** A Copy button that says "Copied" when it worked and explains what to do when it didn't. */
export function CopyButton({ text, label = "Copy", className, size = "sm", variant = "secondary" }: { text: string; label?: string; className?: string; size?: "sm" | "default"; variant?: "secondary" | "default" | "ghost" }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        size={size}
        variant={variant}
        className={className}
        onClick={async (e) => {
          clearTimeout(timer.current);
          const button = e.currentTarget;
          setState((await copyText(text, button)) ? "copied" : "failed");
          timer.current = setTimeout(() => setState("idle"), 2500);
        }}
      >
        {state === "copied" ? <Check className="size-4" /> : <Copy className="size-4" />}
        {state === "copied" ? "Copied" : label}
      </Button>
      <span role="status" aria-live="polite" className="text-xs text-crit">
        {state === "failed" ? "Couldn't copy. Select the text and press Ctrl+C." : ""}
      </span>
    </span>
  );
}

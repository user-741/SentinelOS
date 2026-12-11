"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/primitives";
import { Dialog, DialogContent } from "@/components/ui/dialog";

type Request = { text: string; title?: string; action?: string; destructive?: boolean; resolve: (ok: boolean) => void };
let show: ((r: Request) => void) | null = null;

/**
 * Asks the user to confirm in SentinelOS's own dialog, instead of the browser's plain box.
 * The first line of `text` becomes the title unless one is given. Resolves true on confirm.
 * Falls back to the browser's box if the dialog isn't mounted (it always is under the root layout).
 */
export function confirmDialog(text: string, opts: { title?: string; action?: string; destructive?: boolean } = {}): Promise<boolean> {
  if (!show) return Promise.resolve(window.confirm(text));
  return new Promise((resolve) => show!({ text, ...opts, resolve }));
}

/** Mounted once in the root layout. */
export function ConfirmHost() {
  const [req, setReq] = useState<Request | null>(null);
  useEffect(() => {
    show = (r) => setReq(r);
    return () => {
      show = null;
    };
  }, []);
  const close = (v: boolean) => {
    req?.resolve(v);
    setReq(null);
  };
  const lines = (req?.text ?? "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const title = req?.title ?? lines[0] ?? "Are you sure?";
  const body = req?.title ? lines : lines.slice(1);
  return (
    <Dialog open={!!req} onOpenChange={(o) => !o && close(false)}>
      <DialogContent title={title} className="max-w-md">
        <div>
          {body.length > 0 && (
            <div className="space-y-2 text-[13.5px] text-muted-foreground">
              {body.map((l, i) => (
                <p key={i}>{l}</p>
              ))}
            </div>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button autoFocus variant={req?.destructive === false ? "default" : "destructive"} onClick={() => close(true)}>
              {req?.action ?? "Continue"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

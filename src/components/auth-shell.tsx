import os from "node:os";
import { Wordmark } from "@/components/brand";
import { APP_VERSION } from "@/lib/version";

/**
 * Sign-in and first-run screens: the brand panel on the left says plainly where this console runs
 * and what it keeps, the form sits on the right.
 */
export function AuthShell({ title, intro, children, footer }: { title: string; intro?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) {
  const desktop = process.env.SENTINEL_DESKTOP === "1";
  return (
    <div className="flex min-h-screen bg-background">
      <aside className="relative hidden w-[400px] shrink-0 flex-col justify-between bg-nav p-10 text-nav-foreground lg:flex">
        <div className="text-white">
          <Wordmark sub="IT monitoring and support" />
        </div>
        <div className="max-w-[300px] space-y-5 text-[13.5px] leading-relaxed">
          <p className="text-[19px] font-medium leading-snug text-white">See every computer you look after, and fix it before anyone has to call.</p>
          <dl className="space-y-3 border-t border-white/10 pt-5">
            <div>
              <dt className="text-xs text-nav-foreground/80">This console</dt>
              <dd className="text-white">{desktop ? `Running on ${os.hostname()}` : "Running on your server"}</dd>
            </div>
            <div>
              <dt className="text-xs text-nav-foreground/80">Your data</dt>
              <dd className="text-white">{desktop ? "Stays on this computer" : "Stays in your own database"}</dd>
            </div>
          </dl>
        </div>
        <p className="text-xs text-nav-foreground/75">
          Version {APP_VERSION} · MIT License · © 2026 Latif Naderi
        </p>
      </aside>
      <main className="flex flex-1 items-center justify-center px-5 py-10">
        <div className="w-full max-w-[360px]">
          <div className="mb-8 lg:hidden">
            <Wordmark />
          </div>
          <h1 className="text-[22px] font-semibold leading-tight">{title}</h1>
          {intro && <p className="mt-1.5 text-[13px] text-muted-foreground">{intro}</p>}
          <div className="mt-6">{children}</div>
          {footer && <div className="mt-8 border-t pt-4 text-xs leading-relaxed text-muted-foreground">{footer}</div>}
        </div>
      </main>
    </div>
  );
}

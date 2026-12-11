import { Mark } from "@/components/brand";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const s = (await prisma.appSetting.findUnique({ where: { key: "helpdesk" } }))?.value as { portalTitle?: string } | undefined;
  return { title: { default: s?.portalTitle || "IT help", template: `%s · ${s?.portalTitle || "IT help"}` } };
}

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const s = (await prisma.appSetting.findUnique({ where: { key: "helpdesk" } }))?.value as { portalTitle?: string } | undefined;
  return (
    <div className="min-h-screen bg-background">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground">
        Skip to main content
      </a>
      <header className="border-b bg-surface">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-2.5 px-4">
          <Mark tile className="size-6" />
          <span className="text-[15px] font-semibold">{s?.portalTitle || "IT help"}</span>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-4 py-6 focus:outline-none">
        {children}
      </main>
      <footer className="mx-auto max-w-3xl px-4 pb-8 text-xs text-muted-foreground">Helpdesk by SentinelOS</footer>
    </div>
  );
}

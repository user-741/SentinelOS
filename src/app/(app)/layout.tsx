import { redirect } from "next/navigation";
import { getCurrentUser, getUserPendingTwoStep } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { MobileNav, Sidebar } from "@/components/shell/sidebar";
import { Topbar } from "@/components/shell/topbar";
import { updateStatus } from "@/lib/update-check";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  // Two-step sign-in is compulsory and this person hasn't set it up: that comes first.
  if (!user) redirect((await getUserPendingTwoStep()) ? "/two-step-setup" : "/login");
  // Staff accounts only ever see the self-service portal.
  if (user.role === "STAFF") redirect("/portal");
  const update = await updateStatus().catch(() => null);

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground">
        Skip to main content
      </a>
      <Sidebar role={user.role} update={update?.available ? { version: update.latest!, url: update.url } : null} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar user={user} canEnroll={can(user.role, "enrollment:manage")} />
        <MobileNav role={user.role} />
        <main id="main" tabIndex={-1} className="flex-1 px-4 py-6 focus:outline-none lg:px-8 lg:py-7">{children}</main>
      </div>
    </div>
  );
}

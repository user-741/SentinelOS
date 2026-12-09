import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { LoginForm } from "./login-form";
import { InstallAppButton } from "@/components/pwa";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  if ((await prisma.user.count()) === 0) redirect("/setup");
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <ShieldCheck className="size-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">SentinelOS</h1>
            <p className="text-sm text-muted-foreground">Sign in to the operations console</p>
          </div>
        </div>
        {(await searchParams).expired && (
          <p role="status" className="mb-3 rounded-md border border-warn/30 bg-warn/10 px-3 py-2 text-sm text-warn">
            Your session expired. Sign in again to continue.
          </p>
        )}
        <LoginForm />
        <div className="mt-4 flex justify-center">
          <InstallAppButton />
        </div>
        <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
          Authorised personnel only. All sign-in attempts and administrative actions are recorded in the audit log.
        </p>
      </div>
    </div>
  );
}

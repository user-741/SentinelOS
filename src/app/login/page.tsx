import { redirect } from "next/navigation";
import { getCurrentUser, getUserPendingTwoStep } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { LoginForm } from "./login-form";
import { InstallAppButton } from "@/components/pwa";
import { AuthShell } from "@/components/auth-shell";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  if (await getUserPendingTwoStep()) redirect("/two-step-setup");
  if ((await prisma.user.count()) === 0) redirect("/setup");
  return (
    <AuthShell title="Sign in" intro="Use the account your administrator gave you." footer="Only people with an account can sign in. Every sign-in and change is recorded in the audit log.">
      {(await searchParams).expired && (
        <p role="status" className="mb-4 rounded-md bg-warn/10 px-3 py-2 text-[13px] text-warn">
          Your session ended. Sign in again to carry on.
        </p>
      )}
      <LoginForm />
      <div className="mt-4">
        <InstallAppButton />
      </div>
    </AuthShell>
  );
}

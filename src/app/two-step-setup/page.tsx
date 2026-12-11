import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser, getUserPendingTwoStep } from "@/lib/auth/session";
import { Mark } from "@/components/brand";
import { SignOutLink } from "@/components/shell/topbar";
import { TwoStepCard } from "@/app/(app)/settings/settings-client";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up two-step sign-in" };

/**
 * Shown instead of the console when two-step sign-in is compulsory and this person hasn't set it
 * up. Outside the console layout, so nothing from the console is rendered for them.
 */
export default async function TwoStepSetupPage() {
  // Pending until two-step is on; after that, the normal signed-in user (to show Continue).
  const user = (await getUserPendingTwoStep()) ?? (await getCurrentUser());
  if (!user) redirect("/login");
  if (user.role === "STAFF") redirect("/portal");
  const mine = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { totpEnabledAt: true, recoveryCodeHashes: true } });
  const done = !!mine.totpEnabledAt;
  return (
    <main id="main" className="mx-auto max-w-xl space-y-5 px-4 py-12">
      <Mark className="size-9" />
      <div className="space-y-1">
        <h1 className="text-xl font-semibold">Set up two-step sign-in</h1>
        <p className="text-sm text-muted-foreground">
          Your administrator requires it for everyone who uses SentinelOS, because SentinelOS can control every computer. It takes a minute with an authenticator app on your phone.
        </p>
      </div>
      <div className="rounded-md border p-5">
        <TwoStepCard enabled={done} recoveryCodesLeft={mine.recoveryCodeHashes.length} justUsedRecovery={null} />
      </div>
      <div className="flex items-center gap-4">
        {done && (
          <Link href="/" className="inline-flex h-8 items-center rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            Continue to SentinelOS
          </Link>
        )}
        <SignOutLink />
      </div>
    </main>
  );
}

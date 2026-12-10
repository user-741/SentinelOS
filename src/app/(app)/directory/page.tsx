import { redirect } from "next/navigation";
import { UserSearch } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { directoryPcs, recentAccountChecks } from "@/lib/queries/directory";
import { Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader } from "@/components/ui/primitives";
import { AutoRefresh } from "@/components/auto-refresh";
import { AccountCheck } from "@/components/account-check";
import { CheckAccountForm } from "./check-form";
import { CloudAccountCheck } from "@/components/cloud-account-check";
import { getM365 } from "@/lib/m365";
import Link from "next/link";

export const metadata = { title: "Directory" };

export default async function DirectoryPage({ searchParams }: { searchParams: Promise<{ user?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "commands:execute")) redirect("/");
  const sp = await searchParams;
  const [pcs, checks, m365] = await Promise.all([directoryPcs(), recentAccountChecks(), getM365()]);
  const pending = checks.some((c) => [c.check, ...c.followUps].some((x) => ["QUEUED", "DISPATCHED", "RUNNING"].includes(x.status)));
  return (
    <div className="mx-auto max-w-[1100px] space-y-4">
      <PageHeader
        title="Directory"
        description="Find out why someone can't sign in to Active Directory or Microsoft 365, and fix it. Every answer comes from your domain controller or Microsoft; nothing is guessed. Passwords are never set, shown or stored."
        actions={pending ? <AutoRefresh seconds={5} generatedAt={new Date().toISOString()} /> : undefined}
      />
      <Card>
        <CardHeader>
          <CardTitle>Microsoft 365</CardTitle>
        </CardHeader>
        <CardContent>
          {m365 ? (
            <CloudAccountCheck defaultUpn={sp.user?.includes("@") ? sp.user : ""} canBlock={can(user.role, "commands:destructive")} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Connect Microsoft 365 in{" "}
              <Link href="/settings#m365" className="text-primary underline underline-offset-2">
                Settings
              </Link>{" "}
              to check Entra ID accounts: blocked sign-in, licences, MFA methods and last sign-in.
            </p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Active Directory</CardTitle>
        </CardHeader>
        <CardContent>
          {pcs.length === 0 ? (
            <div className="space-y-2 text-sm">
              <p>No PC can query Active Directory yet. Install the agent on a domain controller, or on a domain-joined PC with the Active Directory tools (RSAT) installed. It appears here within an hour.</p>
              <p className="text-xs text-muted-foreground">
                Checking accounts works from any domain-joined PC with RSAT. Unlocking, enabling and disabling need a domain controller, or a PC whose computer account has been delegated those rights, because the agent runs as that computer.
              </p>
            </div>
          ) : (
            <CheckAccountForm pcs={pcs} defaultUsername={sp.user} />
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Recent checks</CardTitle>
        </CardHeader>
        {checks.length === 0 ? (
          <EmptyState icon={<UserSearch />} title="No checks yet" />
        ) : (
          <div className="divide-y">
            {checks.map((c) => (
              <AccountCheck key={c.check.id} run={c.check} followUps={c.followUps} canAct={can(user.role, "commands:execute")} canDisable={can(user.role, "commands:destructive")} />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

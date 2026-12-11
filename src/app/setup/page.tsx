import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { PASSWORD_RULES } from "@/lib/auth/password";
import { SetupForm } from "./setup-form";
import { AuthShell } from "@/components/auth-shell";

export const metadata = { title: "Welcome" };
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  if ((await prisma.user.count()) > 0) redirect("/login");
  return (
    <AuthShell
      title="Set up SentinelOS"
      intro="Create the administrator account. You'll use it to add computers and invite the rest of your team."
      footer="This screen only appears until the first account exists. Add technicians and viewers later in Settings."
    >
      <SetupForm rules={PASSWORD_RULES} />
    </AuthShell>
  );
}

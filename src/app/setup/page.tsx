import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { prisma } from "@/lib/db";
import { PASSWORD_RULES } from "@/lib/auth/password";
import { SetupForm } from "./setup-form";

export const metadata = { title: "Welcome" };
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  if ((await prisma.user.count()) > 0) redirect("/login");
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <ShieldCheck className="size-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Welcome to SentinelOS</h1>
            <p className="text-sm text-muted-foreground">Create the administrator account to finish setting up.</p>
          </div>
        </div>
        <SetupForm rules={PASSWORD_RULES} />
        <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
          This screen is only available until the first account exists. You can add technicians and viewers later under Settings.
        </p>
      </div>
    </div>
  );
}

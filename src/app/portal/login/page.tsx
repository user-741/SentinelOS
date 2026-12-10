import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { LoginForm } from "@/app/login/login-form";

export const metadata = { title: "Sign in" };

export default async function PortalLogin() {
  const user = await getCurrentUser();
  if (user) redirect(user.role === "STAFF" ? "/portal" : "/");
  return (
    <div className="mx-auto max-w-sm space-y-4 pt-6">
      <div>
        <h1 className="text-lg font-semibold">Sign in to get IT help</h1>
        <p className="text-sm text-muted-foreground">Use the email and password you chose from your invite. If you don&apos;t have one, ask IT.</p>
      </div>
      <LoginForm />
    </div>
  );
}

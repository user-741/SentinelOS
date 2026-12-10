import { prisma } from "@/lib/db";
import { PASSWORD_RULES } from "@/lib/auth/password";
import { hashInvite } from "@/lib/portal";
import { WelcomeForm } from "../portal-client";

export const metadata = { title: "Welcome" };

export default async function Welcome({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token ?? "";
  const invite = token.length >= 20 ? await prisma.portalInvite.findUnique({ where: { tokenHash: hashInvite(token) }, include: { employee: { select: { name: true, email: true, isActive: true } } } }) : null;
  const valid = invite && !invite.usedAt && invite.expiresAt > new Date() && invite.employee.isActive;
  return (
    <div className="mx-auto max-w-sm space-y-4 pt-6">
      {valid ? (
        <>
          <div>
            <h1 className="text-lg font-semibold">Welcome, {invite.employee.name.split(" ")[0]}</h1>
            <p className="text-sm text-muted-foreground">Choose a password for {invite.employee.email}. You&apos;ll use it to ask IT for help and see what&apos;s happening with your requests.</p>
          </div>
          <WelcomeForm token={token} rules={PASSWORD_RULES} />
        </>
      ) : (
        <div>
          <h1 className="text-lg font-semibold">This link doesn&apos;t work</h1>
          <p className="text-sm text-muted-foreground">It may have expired or already been used. Ask IT to send you a new one.</p>
        </div>
      )}
    </div>
  );
}

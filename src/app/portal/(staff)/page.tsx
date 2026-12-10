import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { relativeTime } from "@/lib/format";
import { IMPACT } from "@/lib/portal";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";
import { NewRequestForm } from "../portal-client";
import { STAFF_STATUS } from "../status";

export const metadata = { title: "My requests" };

export default async function PortalHome() {
  const user = (await getCurrentUser())!;
  const account = await prisma.user.findUnique({ where: { id: user.id }, select: { employeeId: true } });
  const employeeId = account?.employeeId ?? "";
  const [tickets, devices] = await Promise.all([
    prisma.ticket.findMany({ where: { requesterId: employeeId }, orderBy: [{ updatedAt: "desc" }], take: 100, select: { id: true, number: true, title: true, status: true, updatedAt: true } }),
    prisma.device.findMany({ where: { ownerId: employeeId }, orderBy: { hostname: "asc" }, select: { id: true, hostname: true } }),
  ]);
  const open = tickets.filter((t) => t.status !== "CLOSED");
  const closed = tickets.filter((t) => t.status === "CLOSED");
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Ask for help</CardTitle>
        </CardHeader>
        <CardContent>
          <NewRequestForm devices={devices} impact={IMPACT.map((i) => ({ ...i }))} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>My requests</CardTitle>
        </CardHeader>
        {open.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-muted-foreground">You have no open requests.</p>
        ) : (
          <ul className="divide-y">
            {open.map((t) => (
              <li key={t.id}>
                <Link href={`/portal/tickets/${t.id}`} className="flex flex-wrap items-center gap-2 px-4 py-3 hover:bg-accent/50">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{t.title}</span>
                    <span className="text-xs text-muted-foreground">
                      #{t.number} · updated {relativeTime(t.updatedAt)}
                    </span>
                  </span>
                  <Badge tone={STAFF_STATUS[t.status].tone}>{STAFF_STATUS[t.status].label}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {closed.length > 0 && (
          <details className="border-t px-4 py-3 text-sm">
            <summary className="cursor-pointer text-muted-foreground">Closed requests ({closed.length})</summary>
            <ul className="mt-2 space-y-1">
              {closed.map((t) => (
                <li key={t.id}>
                  <Link href={`/portal/tickets/${t.id}`} className="text-primary underline underline-offset-2">
                    #{t.number} {t.title}
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>
    </div>
  );
}

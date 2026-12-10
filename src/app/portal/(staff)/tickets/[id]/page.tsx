import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { idSchema } from "@/lib/validation";
import { Badge, Card, CardContent } from "@/components/ui/primitives";
import { PortalReply, PortalResolveButtons } from "../../../portal-client";
import { STAFF_STATUS } from "../../../status";

export const metadata = { title: "Request" };

export default async function PortalTicket({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const user = (await getCurrentUser())!;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const account = await prisma.user.findUnique({ where: { id: user.id }, select: { employeeId: true } });
  const t = await prisma.ticket.findFirst({
    where: { id: id.data, requesterId: account?.employeeId ?? "-" },
    include: {
      device: { select: { hostname: true } },
      // Only what the requester is meant to see: replies, never internal notes.
      comments: { where: { isInternal: false }, orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } }, requester: { select: { name: true } } } },
    },
  });
  if (!t) notFound();
  const s = STAFF_STATUS[t.status];
  const isNew = (await searchParams).new === "1";
  return (
    <div className="space-y-4">
      <Link href="/portal" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-3.5" /> My requests
      </Link>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight">{t.title}</h1>
          <Badge tone={s.tone}>{s.label}</Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Request #{t.number} · sent {formatDateTime(t.createdAt)}
          {t.device ? ` · ${t.device.hostname}` : ""}
        </p>
      </div>
      {isNew && (
        <p role="status" className="rounded-md border border-ok/30 bg-ok/10 px-3 py-2 text-sm">
          Thanks, IT has your request. You&apos;ll see replies here{"" /* and by email when it's set up */}.
        </p>
      )}
      {t.status === "RESOLVED" && (
        <Card className="border-ok/40">
          <CardContent className="space-y-3">
            <p className="text-sm">
              IT has marked this as fixed.{t.resolution ? ` What they did: ${t.resolution}` : ""} Is it working for you now?
            </p>
            <PortalResolveButtons ticketId={t.id} />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardContent className="space-y-4">
          <div>
            <div className="text-xs text-muted-foreground">You wrote</div>
            <p className="mt-0.5 whitespace-pre-wrap text-sm">{t.description}</p>
          </div>
          {t.comments.map((c) => (
            <div key={c.id} className={c.requesterId ? "border-l-2 border-border pl-3" : "border-l-2 border-primary pl-3"}>
              <div className="text-xs text-muted-foreground">
                {c.requesterId ? "You" : (c.author?.name ?? "IT support")} · {formatDateTime(c.createdAt)}
              </div>
              <p className="mt-0.5 whitespace-pre-wrap text-sm">{c.body}</p>
            </div>
          ))}
          {t.status !== "CLOSED" ? (
            <PortalReply ticketId={t.id} waiting={t.status === "WAITING"} />
          ) : (
            <div className="space-y-2 border-t pt-3">
              <p className="text-sm text-muted-foreground">This request is closed. Still having the problem?</p>
              <PortalResolveButtons ticketId={t.id} closed />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

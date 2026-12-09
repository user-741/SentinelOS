import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { env } from "@/lib/env";
import { formatDateTime, relativeTime } from "@/lib/format";
import { PASSWORD_RULES } from "@/lib/auth/password";
import { THRESHOLDS } from "@/lib/device-status";
import { Badge, Card, CardContent, CardHeader, CardTitle, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { ChangePasswordForm, NewUserButton, UserRowActions } from "./settings-client";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const isAdmin = can(me.role, "users:manage");
  const users = isAdmin
    ? await prisma.user.findMany({ orderBy: { createdAt: "asc" }, include: { role: true, _count: { select: { sessions: true } } } })
    : [];
  const cfg = env();

  return (
    <div className="mx-auto max-w-[1100px] space-y-4">
      <PageHeader title="Settings" />

      <Card>
        <CardHeader>
          <CardTitle>Your account</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-6 md:grid-cols-2">
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-muted-foreground">Name</dt>
              <dd>{me.name}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Email</dt>
              <dd>{me.email}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Role</dt>
              <dd>{me.role.toLowerCase()}</dd>
            </div>
          </dl>
          <div>
            <h3 className="mb-2 text-sm font-medium">Change password</h3>
            <p className="mb-3 text-xs text-muted-foreground">{PASSWORD_RULES} Changing it signs out your other sessions.</p>
            <ChangePasswordForm />
          </div>
        </CardContent>
      </Card>

      {isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle>Console users</CardTitle>
            <NewUserButton rules={PASSWORD_RULES} />
          </CardHeader>
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Email</Th>
                <Th>Role</Th>
                <Th>Status</Th>
                <Th>Last sign-in</Th>
                <Th>Active sessions</Th>
                <Th className="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <Td className="font-medium">
                    {u.name} {u.id === me.id && <Badge>you</Badge>}
                  </Td>
                  <Td className="text-muted-foreground">{u.email}</Td>
                  <Td>{u.role.name.toLowerCase()}</Td>
                  <Td>
                    <Badge tone={u.isActive ? "ok" : "neutral"}>{u.isActive ? "active" : "disabled"}</Badge>
                    {u.lockedUntil && u.lockedUntil > new Date() && (
                      <Badge tone="warn" className="ml-1">
                        locked
                      </Badge>
                    )}
                  </Td>
                  <Td className="text-muted-foreground" title={formatDateTime(u.lastLoginAt)}>
                    {relativeTime(u.lastLoginAt)}
                  </Td>
                  <Td className="tabular">{u._count.sessions}</Td>
                  <Td className="text-right">{u.id !== me.id && <UserRowActions user={{ id: u.id, role: u.role.name, isActive: u.isActive }} />}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Platform configuration</CardTitle>
          <span className="text-xs text-muted-foreground">Read from environment variables</span>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
            <Row k="Session lifetime" v={`${cfg.SESSION_TTL_HOURS} hours`} />
            <Row k="Idle timeout" v={`${cfg.SESSION_IDLE_MINUTES} minutes`} />
            <Row k="Demo mode" v={cfg.DEMO_MODE ? "Enabled" : "Disabled"} />
            <Row k="Secure cookies" v={cfg.COOKIE_SECURE ? "Yes (HTTPS)" : "No (local HTTP)"} />
            <Row k="CPU warning / critical" v={`${THRESHOLDS.cpu.warn}% / ${THRESHOLDS.cpu.crit}%`} />
            <Row k="Memory warning / critical" v={`${THRESHOLDS.memory.warn}% / ${THRESHOLDS.memory.crit}%`} />
            <Row k="Disk warning / critical" v={`${THRESHOLDS.disk.warn}% / ${THRESHOLDS.disk.crit}% used`} />
            <Row k="Offline after" v="3 missed heartbeats (min. 3 minutes)" />
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">Per-rule alert thresholds, cooldowns and deduplication become editable with the alert engine in Phase 3.</p>
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-border/60 py-1.5">
      <dt className="text-muted-foreground">{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

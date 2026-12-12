import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser, twoStepRequired } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { env } from "@/lib/env";
import { formatDateTime, relativeTime, enumLabel } from "@/lib/format";
import { PASSWORD_RULES } from "@/lib/auth/password";
import { Badge, Card, CardContent, CardHeader, CardTitle, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { AgentProtectionToggle, RelaySettings, AlertRulesForm, ApiTokens, ChangePasswordForm, NewUserButton, NotificationSettings, RequireTwoStepToggle, TwoStepCard, UpdateCheckToggle, UserRowActions } from "./settings-client";
import { updateStatus } from "@/lib/update-check";
import { APP_VERSION } from "@/lib/version";
import { decryptSecret } from "@/lib/auth/totp";
import { maskTarget } from "@/lib/notify-format";
import { agentEndpoint, isDesktopApp } from "@/lib/agent-config";
import { MailInSettings, PortalSettings, SlaSettings } from "./helpdesk-settings";
import { getSlaPolicy, portalUrl } from "@/lib/tickets";
import { getMailIn } from "@/lib/mail-in";
import { getM365, M365_PERMISSIONS } from "@/lib/m365";
import { M365Settings } from "./m365-settings";
import { AiSettings } from "./ai-settings";
import { getAi } from "@/lib/ai";
import { protectionEnabled } from "@/lib/agent-protection";
import { relaySettings } from "@/lib/relay";
import { ALERT_DEFAULTS } from "@/lib/alerts";

export const metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ recovery?: string }> }) {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const sp = await searchParams;
  const justUsedRecovery = sp.recovery !== undefined && /^\d+$/.test(sp.recovery) ? Number(sp.recovery) : null;
  const mine = await prisma.user.findUniqueOrThrow({ where: { id: me.id }, select: { totpEnabledAt: true, recoveryCodeHashes: true } });
  const isAdmin = can(me.role, "users:manage");
  const users = isAdmin
    ? await prisma.user.findMany({ where: { role: { name: { not: "STAFF" } } }, orderBy: { createdAt: "asc" }, include: { role: true, _count: { select: { sessions: true } } } })
    : [];
  const cfg = env();
  const endpoint = agentEndpoint();
  const saved = can(me.role, "alerts:configure") ? await prisma.alertRule.findMany({ orderBy: { type: "asc" } }) : [];
  // Alert types added after the rules were first saved get their defaults.
  const rules = saved.length ? [...saved, ...Object.entries(ALERT_DEFAULTS).filter(([t]) => !saved.some((r) => r.type === t)).map(([type, d]) => ({ type, ...d }))] : saved;
  const protectOn = await protectionEnabled();
  const relay = can(me.role, "settings:manage") ? await relaySettings() : null;
  const requireTwoStep = await twoStepRequired();
  const canNotify = can(me.role, "notifications:manage");
  const update = await updateStatus(true).catch(() => null);
  const tokens = can(me.role, "reports:export")
    ? await prisma.apiToken.findMany({ where: { userId: me.id, revokedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, prefix: true, createdAt: true, lastUsedAt: true, expiresAt: true } })
    : [];
  const canHelpdesk = can(me.role, "settings:manage");
  const [helpdeskRow, sla, mailIn, m365, ai] = canHelpdesk ? await Promise.all([prisma.appSetting.findUnique({ where: { key: "helpdesk" } }), getSlaPolicy(), getMailIn(), getM365(), getAi()]) : [null, null, null, null, null];
  const helpdesk = (helpdeskRow?.value ?? {}) as { portalTitle?: string; emailRequesters?: boolean; staffShortcut?: boolean };
  const [channels, smtpRow] = canNotify ? await Promise.all([prisma.notificationChannel.findMany({ orderBy: { createdAt: "asc" } }), prisma.appSetting.findUnique({ where: { key: "smtp" } })]) : [[], null];
  const smtpValue = smtpRow?.value as { host: string; port: number; secure: boolean; user?: string; from: string; passwordEnc?: string } | undefined;
  const readTarget = (c: { kind: string; target: string }) => {
    try {
      const t = decryptSecret(c.target);
      return t ? maskTarget(c.kind, t) : "(can't be read on this computer)";
    } catch {
      return "(hidden)";
    }
  };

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
              <dd>{enumLabel(me.role)}</dd>
            </div>
          </dl>
          <div>
            <h3 className="mb-2 text-sm font-medium">Change password</h3>
            <p className="mb-3 text-xs text-muted-foreground">{PASSWORD_RULES} Changing it signs out your other sessions.</p>
            <ChangePasswordForm />
          </div>
        </CardContent>
      </Card>

      <Card id="two-step" className="scroll-mt-20">
        <CardHeader>
          <CardTitle>Two-step sign-in</CardTitle>
        </CardHeader>
        <CardContent>
          <TwoStepCard enabled={!!mine.totpEnabledAt} recoveryCodesLeft={mine.recoveryCodeHashes.length} justUsedRecovery={mine.totpEnabledAt ? justUsedRecovery : null} />
        </CardContent>
      </Card>

      {isAdmin && (
        <Card id="users" className="scroll-mt-20">
          <CardHeader>
            <CardTitle>Console users</CardTitle>
            <NewUserButton rules={PASSWORD_RULES} />
          </CardHeader>
          <Table>
            <thead>
              <tr>
                <Th>User</Th>
                <Th>Role</Th>
                <Th>Status</Th>
                <Th>Two-step</Th>
                <Th>Last sign-in</Th>
                <Th>Sessions</Th>
                <Th className="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <Td>
                    <div className="font-medium">
                      {u.name} {u.id === me.id && <Badge>You</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground">{u.email}</div>
                  </Td>
                  <Td>{enumLabel(u.role.name)}</Td>
                  <Td>
                    <Badge tone={u.isActive ? "ok" : "neutral"}>{u.isActive ? "Active" : "Disabled"}</Badge>
                    {u.lockedUntil && u.lockedUntil > new Date() && (
                      <Badge tone="warn" className="ml-1">
                        Locked
                      </Badge>
                    )}
                  </Td>
                  <Td>{u.totpEnabledAt ? <Badge tone="ok">On</Badge> : <span className="text-muted-foreground">Off</span>}</Td>
                  <Td className="text-muted-foreground" title={formatDateTime(u.lastLoginAt)}>
                    {relativeTime(u.lastLoginAt)}
                  </Td>
                  <Td className="tabular">{u._count.sessions}</Td>
                  <Td className="text-right">{u.id !== me.id && <UserRowActions user={{ id: u.id, role: u.role.name, isActive: u.isActive, twoStep: !!u.totpEnabledAt, name: u.name }} />}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="border-t px-4 py-3">
            <RequireTwoStepToggle enabled={requireTwoStep} mine={!!mine.totpEnabledAt} />
          </div>
        </Card>
      )}

      {canNotify && (
        <Card id="notifications" className="scroll-mt-20">
          <CardHeader>
            <CardTitle>Notifications</CardTitle>
            <span className="text-xs text-muted-foreground">Email, Microsoft Teams, Slack, Discord</span>
          </CardHeader>
          <CardContent>
            <NotificationSettings
              smtp={smtpValue ? { host: smtpValue.host, port: smtpValue.port, secure: smtpValue.secure, user: smtpValue.user, from: smtpValue.from, hasPassword: !!smtpValue.passwordEnc } : null}
              channels={channels.map((c) => ({ id: c.id, name: c.name, kind: c.kind, target: readTarget(c), minSeverity: c.minSeverity, notifyResolved: c.notifyResolved, isEnabled: c.isEnabled, lastSentAt: c.lastSentAt?.toISOString() ?? null, lastError: c.lastError }))}
            />
          </CardContent>
        </Card>
      )}

      {canHelpdesk && (
        <Card id="helpdesk" className="scroll-mt-20">
          <CardHeader>
            <CardTitle>Helpdesk</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <section aria-labelledby="hd-portal" className="space-y-2">
              <h3 id="hd-portal" className="text-sm font-semibold">Staff portal</h3>
              <PortalSettings initial={{ portalTitle: helpdesk.portalTitle ?? "", emailRequesters: helpdesk.emailRequesters !== false, staffShortcut: helpdesk.staffShortcut === true }} portalUrl={portalUrl()} />
            </section>
            <section aria-labelledby="hd-sla" className="space-y-2 border-t pt-4">
              <h3 id="hd-sla" className="text-sm font-semibold">Response and resolve targets (SLA)</h3>
              {sla && <SlaSettings initial={sla} />}
            </section>
            <section aria-labelledby="hd-mail" className="space-y-2 border-t pt-4">
              <h3 id="hd-mail" className="text-sm font-semibold">Tickets by email</h3>
              <MailInSettings initial={mailIn ? { enabled: mailIn.enabled, host: mailIn.host, port: mailIn.port, secure: mailIn.secure, user: mailIn.user, folder: mailIn.folder, acceptUnknown: mailIn.acceptUnknown, hasPassword: !!mailIn.password, lastCheckedAt: mailIn.lastCheckedAt, lastError: mailIn.lastError, lastCount: mailIn.lastCount } : null} />
            </section>
          </CardContent>
        </Card>
      )}
      {canHelpdesk && (
        <Card id="m365" className="scroll-mt-20">
          <CardHeader>
            <CardTitle>Microsoft 365</CardTitle>
          </CardHeader>
          <CardContent>
            <M365Settings initial={m365 ? { tenantId: m365.tenantId, clientId: m365.clientId, cloud: m365.cloud, hasSecret: m365.hasSecret } : null} permissions={M365_PERMISSIONS} />
          </CardContent>
        </Card>
      )}
      {canHelpdesk && (
        <Card id="ai" className="scroll-mt-20">
          <CardHeader>
            <CardTitle>AI assistant</CardTitle>
          </CardHeader>
          <CardContent>
            <AiSettings initial={ai} />
          </CardContent>
        </Card>
      )}
      {rules.length > 0 && (
        <Card id="alert-rules" className="scroll-mt-20">
          <CardHeader>
            <CardTitle>Alert rules</CardTitle>
            <span className="text-xs text-muted-foreground">When SentinelOS raises an alert</span>
          </CardHeader>
          <CardContent>
            <AlertRulesForm rules={rules.map((r) => ({ type: r.type, enabled: r.enabled, threshold: r.threshold, durationSec: r.durationSec, severity: r.severity }))} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Device connections</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {endpoint ? (
            <>
              <p className="text-muted-foreground">Agents connect to this console at:</p>
              <ul className="space-y-1 font-mono text-xs">
                {endpoint.urls.map((u) => (
                  <li key={u}>{u}</li>
                ))}
              </ul>
              {endpoint.fingerprint && (
                <p className="text-xs text-muted-foreground">
                  Certificate fingerprint (SHA-256): <span className="break-all font-mono text-foreground">{endpoint.fingerprint}</span>
                  <br />
                  Install commands include this fingerprint, so agents only ever talk to this console.
                </p>
              )}
              {isDesktopApp() && <p className="text-xs text-muted-foreground">Computers can only check in while SentinelOS is running on this computer. Closing the window keeps it running in the system tray.</p>}
            </>
          ) : (
            <p className="text-muted-foreground">Device enrollment is not configured on this server. Set SENTINEL_AGENT_URLS to the HTTPS address agents should use.</p>
          )}
          {can(me.role, "settings:manage") && (
            <div className="border-t pt-3">
              <AgentProtectionToggle enabled={protectOn} />
            </div>
          )}
          {relay && (
            <div className="border-t pt-3">
              <RelaySettings initial={{ url: relay.url, status: relay.status }} desktop={isDesktopApp()} />
            </div>
          )}
          <dl className="grid gap-x-8 gap-y-2 pt-2 sm:grid-cols-2">
            <Row k="Session lifetime" v={`${cfg.SESSION_TTL_HOURS} hours`} />
            <Row k="Sign out after inactivity" v={`${cfg.SESSION_IDLE_MINUTES} minutes`} />
          </dl>
        </CardContent>
      </Card>
      {can(me.role, "reports:export") && (
        <Card id="api" className="scroll-mt-20">
          <CardHeader>
            <CardTitle>API access</CardTitle>
          </CardHeader>
          <CardContent>
            <ApiTokens tokens={tokens.map((t) => ({ ...t, createdAt: t.createdAt.toISOString(), lastUsedAt: t.lastUsedAt?.toISOString() ?? null, expiresAt: t.expiresAt?.toISOString() ?? null }))} />
          </CardContent>
        </Card>
      )}

      <Card id="about" className="scroll-mt-20">
        <CardHeader>
          <CardTitle>About</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            SentinelOS {APP_VERSION}.{" "}
            {!update?.enabled
              ? "Update checks are off."
              : update.available
                ? (
                    <>
                      Version {update.latest} is available.{" "}
                      <a href={update.url} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
                        Download it
                      </a>{" "}
                      and run the installer; your data is kept.
                    </>
                  )
                : update.latest
                  ? "You have the latest version."
                  : "Couldn't check for updates (no internet connection, or GitHub couldn't be reached)."}
          </p>
          {can(me.role, "settings:manage") && <UpdateCheckToggle enabled={update?.enabled ?? true} />}
          <p className="text-xs text-muted-foreground">
            Free and open source under the MIT License.{" "}
            <a href="https://github.com/user-741/SentinelOS" target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
              Source code, help and bug reports
            </a>
          </p>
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

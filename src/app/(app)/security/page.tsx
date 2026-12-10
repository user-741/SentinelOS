import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { relativeTime } from "@/lib/format";
import type { PostureReport } from "@/lib/posture";
import { activeThreats, agentProblems, protectionsOff, REMOTE_TOOLS, securityScore, THREAT_STATUS, unapprovedRemoteTools, unusualAdmins, type AgentHealth } from "@/lib/security";
import { postureChecks } from "@/lib/posture";
import { Badge, Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { ApprovedTools, ProtectTools, SecurityActions } from "./security-client";
import { parseFixResult, RESULT_TEXT } from "@/lib/fix-result";
import { enumLabel } from "@/lib/format";

export const metadata = { title: "Security Centre" };

export default async function SecurityPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [devices, apps, secUpdates, setting] = await Promise.all([
    prisma.device.findMany({ where: { credential: { revokedAt: null } }, orderBy: { hostname: "asc" }, select: { id: true, hostname: true, posture: true, postureAt: true, agentHealth: true, agentVersion: true } }),
    prisma.installedApplication.findMany({
      where: { OR: ["anydesk", "teamviewer", "rustdesk", "screenconnect", "connectwise", "splashtop", "logmein", "goto", "ultraviewer", "supremo", "chrome remote", "vnc", "ammyy", "zoho assist", "parsec", "mesh"].map((k) => ({ name: { contains: k, mode: "insensitive" as const } })) },
      select: { deviceId: true, name: true },
      take: 20_000,
    }),
    prisma.deviceUpdate.groupBy({ by: ["deviceId"], where: { isSecurity: true }, _count: true }),
    prisma.appSetting.findUnique({ where: { key: "approvedRemoteTools" } }),
  ]);
  const PROTECT_KEYS = ["set-safe-dns", "block-websites", "app-block-set", "app-block-report", "app-block-clear", "isolate-device", "release-isolation"];
  const [recent, isolated] = await Promise.all([
    prisma.commandExecution.findMany({
      where: { template: { key: { in: PROTECT_KEYS } } },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: { id: true, status: true, stdout: true, stderr: true, createdAt: true, template: { select: { name: true } }, device: { select: { id: true, hostname: true } } },
    }),
    prisma.device.findMany({ where: { isolatedAt: { not: null } }, select: { id: true, hostname: true, isolatedAt: true } }),
  ]);
  const approved = (setting?.value as string[] | undefined) ?? [];
  const appsBy = new Map<string, string[]>();
  for (const a of apps) appsBy.set(a.deviceId, [...(appsBy.get(a.deviceId) ?? []), a.name]);
  const secBy = new Map(secUpdates.map((u) => [u.deviceId, u._count]));

  const rows = devices.map((d) => {
    const p = d.posture as PostureReport | null;
    const checks = postureChecks(p);
    return {
      ...d,
      threats: activeThreats(p),
      allThreats: p?.threats ?? [],
      off: protectionsOff(p),
      tools: unapprovedRemoteTools(appsBy.get(d.id) ?? [], approved),
      admins: unusualAdmins(p?.localAdmins),
      bitlockerOff: p?.bitlocker?.protection === "Off",
      missingSec: secBy.get(d.id) ?? 0,
      agent: agentProblems(d.agentHealth as AgentHealth | null, d.agentVersion),
      score: securityScore(checks.map((c) => c.ok)),
    };
  });
  const reported = rows.filter((r) => r.posture);
  const avg = reported.length ? Math.round(reported.reduce((a, r) => a + (r.score ?? 0), 0) / reported.length) : null;
  const count = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
  const canRun = can(user.role, "commands:execute");

  return (
    <div className="mx-auto max-w-[1400px] space-y-4">
      <PageHeader
        title="Security Centre"
        description="Threats Microsoft Defender found, protections that are off, remote-access tools nobody approved, extra administrator accounts and missing security updates, across every PC. SentinelOS works with Defender rather than replacing it."
        actions={canRun && rows.length ? <SecurityActions /> : undefined}
      />
      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={<ShieldCheck />} title="No PCs yet">
            Add a device and its security report appears here within an hour.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            <Stat label="Average security score" value={avg === null ? "-" : `${avg}%`} tone={avg === null ? undefined : avg >= 90 ? "ok" : avg >= 70 ? "warn" : "crit"} />
            <Stat label="PCs with active threats" value={count((r) => r.threats.length > 0)} tone={count((r) => r.threats.length > 0) ? "crit" : "ok"} />
            <Stat label="Protection turned off" value={count((r) => r.off.length > 0)} tone={count((r) => r.off.length > 0) ? "crit" : "ok"} />
            <Stat label="Unapproved remote tools" value={count((r) => r.tools.length > 0)} tone={count((r) => r.tools.length > 0) ? "warn" : "ok"} />
            <Stat label="Extra admin accounts" value={count((r) => r.admins.length > 0)} tone={count((r) => r.admins.length > 0) ? "warn" : "ok"} />
            <Stat label="Missing security updates" value={count((r) => r.missingSec > 0)} tone={count((r) => r.missingSec > 0) ? "warn" : "ok"} />
            <Stat label="Agents needing attention" value={count((r) => r.agent.length > 0)} tone={count((r) => r.agent.length > 0) ? "warn" : "ok"} />
          </div>

          <Section title="Threats found by Microsoft Defender" empty="Defender hasn't found anything in the last 30 days that still needs attention." count={count((r) => r.threats.length > 0)}>
            <Table>
              <thead>
                <tr>
                  <Th>PC</Th>
                  <Th>Threat</Th>
                  <Th>Status</Th>
                  <Th>Found</Th>
                  <Th>Where</Th>
                </tr>
              </thead>
              <tbody>
                {rows.flatMap((r) =>
                  r.threats.map((t, i) => (
                    <tr key={`${r.id}-${t.id}-${i}`}>
                      <Td><DeviceLink id={r.id} name={r.hostname} tab="security" /></Td>
                      <Td className="font-medium">{t.name || "Unknown threat"}</Td>
                      <Td><Badge tone="crit">{THREAT_STATUS[t.status ?? 0] ?? "Unknown"}</Badge></Td>
                      <Td className="text-muted-foreground">{t.detectedAt ? relativeTime(new Date(t.detectedAt)) : "-"}</Td>
                      <Td className="max-w-[360px] truncate font-mono text-xs" title={t.resources?.join("\n")}>{t.resources?.[0] ?? "-"}</Td>
                    </tr>
                  )),
                )}
              </tbody>
            </Table>
          </Section>

          <Section title="Protection turned off" empty="Antivirus, real-time protection and the firewall are on everywhere that reported." count={count((r) => r.off.length > 0)}>
            <Table>
              <thead>
                <tr>
                  <Th>PC</Th>
                  <Th>Off</Th>
                  <Th>Reported</Th>
                </tr>
              </thead>
              <tbody>
                {rows.filter((r) => r.off.length).map((r) => (
                  <tr key={r.id}>
                    <Td><DeviceLink id={r.id} name={r.hostname} tab="changes" /></Td>
                    <Td>{r.off.join(", ")}</Td>
                    <Td className="text-muted-foreground">{r.postureAt ? relativeTime(r.postureAt) : "-"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Section>

          <Section title="Remote-access tools nobody approved" empty="No unapproved remote-access tools are installed." count={count((r) => r.tools.length > 0)}
            note="Scammers and attackers use the same tools IT teams do. Ask the user about any you didn't install; approve the ones your team uses below.">
            <Table>
              <thead>
                <tr>
                  <Th>PC</Th>
                  <Th>Tool</Th>
                  <Th>Installed as</Th>
                </tr>
              </thead>
              <tbody>
                {rows.flatMap((r) =>
                  r.tools.map((t) => (
                    <tr key={`${r.id}-${t.id}`}>
                      <Td><DeviceLink id={r.id} name={r.hostname} tab="applications" /></Td>
                      <Td className="font-medium">{t.name}</Td>
                      <Td className="text-muted-foreground">{t.app}</Td>
                    </tr>
                  )),
                )}
              </tbody>
            </Table>
          </Section>

          <Section title="Extra administrator accounts" empty="Only the built-in Administrator and domain admin groups have admin rights." count={count((r) => r.admins.length > 0)}
            note="People who use an admin account every day let malware install itself. Give them a standard account, and a separate admin account if they need one.">
            <Table>
              <thead>
                <tr>
                  <Th>PC</Th>
                  <Th>Administrators</Th>
                </tr>
              </thead>
              <tbody>
                {rows.filter((r) => r.admins.length).map((r) => (
                  <tr key={r.id}>
                    <Td><DeviceLink id={r.id} name={r.hostname} tab="security" /></Td>
                    <Td className="font-mono text-xs">{r.admins.join(", ")}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Section>

          <Section title="Agents needing attention" empty="Every agent is reporting normally." count={count((r) => r.agent.length > 0)}>
            <Table>
              <thead>
                <tr>
                  <Th>PC</Th>
                  <Th>Problem</Th>
                </tr>
              </thead>
              <tbody>
                {rows.filter((r) => r.agent.length).map((r) => (
                  <tr key={r.id}>
                    <Td><DeviceLink id={r.id} name={r.hostname} tab="troubleshoot" /></Td>
                    <Td className="text-sm">{r.agent.join(". ")}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Section>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>BitLocker and updates</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p>
                  <span className="font-medium">{count((r) => r.bitlockerOff)}</span> PCs have BitLocker off: a stolen laptop exposes its files.{" "}
                  <Link href="/devices?compliance=at_risk" className="text-primary underline underline-offset-2">See them</Link>
                </p>
                <p>
                  <span className="font-medium">{count((r) => r.missingSec > 0)}</span> PCs are missing security updates.{" "}
                  <Link href="/updates?filter=security" className="text-primary underline underline-offset-2">Install them</Link>
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Approved remote-access tools</CardTitle>
              </CardHeader>
              <CardContent>
                <ApprovedTools tools={REMOTE_TOOLS.map((t) => ({ id: t.id, name: t.name }))} approved={approved} canEdit={can(user.role, "settings:manage")} />
              </CardContent>
            </Card>
          </div>
          {isolated.length > 0 && (
            <Card className="border-crit/40">
              <CardHeader>
                <CardTitle>Isolated from the network</CardTitle>
              </CardHeader>
              <ul className="divide-y text-sm">
                {isolated.map((d) => (
                  <li key={d.id} className="flex items-center gap-2 px-4 py-2">
                    <Link href={`/devices/${d.id}`} className="font-medium hover:text-primary">
                      {d.hostname}
                    </Link>
                    <span className="text-xs text-muted-foreground">since {relativeTime(d.isolatedAt)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Protect PCs</CardTitle>
            </CardHeader>
            <CardContent>
              <ProtectTools canRun={canRun} />
            </CardContent>
          </Card>
          {recent.length > 0 && (
            <Card className="min-w-0">
              <CardHeader>
                <CardTitle>Recent protection results</CardTitle>
              </CardHeader>
              <Table>
                <thead>
                  <tr>
                    <Th>PC</Th>
                    <Th>What</Th>
                    <Th>Result</Th>
                    <Th>When</Th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((r) => {
                    const fix = parseFixResult(r.stdout);
                    return (
                      <tr key={r.id}>
                        <Td>
                          <Link href={`/devices/${r.device.id}?tab=commands`} className="hover:text-primary">
                            {r.device.hostname}
                          </Link>
                        </Td>
                        <Td>{r.template.name}</Td>
                        <Td className="max-w-[460px]">
                          {fix ? (
                            <span>
                              <Badge tone={RESULT_TEXT[fix.result].tone}>{RESULT_TEXT[fix.result].label}</Badge> {fix.summary}
                            </span>
                          ) : r.status === "FAILED" || r.status === "TIMED_OUT" ? (
                            <span className="text-crit">{(r.stderr ?? "").split("\n")[0].slice(0, 200) || enumLabel(r.status)}</span>
                          ) : (
                            <span className="text-muted-foreground">{enumLabel(r.status)}</span>
                          )}
                        </Td>
                        <Td className="whitespace-nowrap text-muted-foreground">{relativeTime(r.createdAt)}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </Card>
          )}
          <p className="text-xs text-muted-foreground">
            Security reports arrive with each PC&apos;s hourly inventory, and straight after a scan. SentinelOS works with Microsoft Defender rather than replacing it. Isolate a single PC from its Security tab.
          </p>
        </>
      )}
    </div>
  );
}

function Section({ title, empty, count, note, children }: { title: string; empty: string; count: number; note?: string; children: React.ReactNode }) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <div>
          <CardTitle>{title}</CardTitle>
          {note && count > 0 && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
        </div>
        <Badge tone={count ? "warn" : "ok"}>{count ? `${count} PC${count === 1 ? "" : "s"}` : "All clear"}</Badge>
      </CardHeader>
      {count ? children : <p className="px-4 pb-4 text-sm text-muted-foreground">{empty}</p>}
    </Card>
  );
}

function DeviceLink({ id, name, tab }: { id: string; name: string; tab: string }) {
  return (
    <Link href={`/devices/${id}?tab=${tab}`} className="font-medium hover:text-primary">
      {name}
    </Link>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: "ok" | "warn" | "crit" }) {
  return (
    <Card className="p-4">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className={cn("tabular mt-2 text-2xl font-semibold", tone === "ok" && "text-ok", tone === "warn" && "text-warn", tone === "crit" && "text-crit")}>{value}</div>
    </Card>
  );
}

/**
 * Base data every SentinelOS database needs: roles, default alert rules and the
 * PowerShell command allowlist. Idempotent. Used by the CLI seed and the desktop app.
 */
import { MORE_TEMPLATES } from "./command-templates-more";
import { FIX_TEMPLATES } from "./command-templates-fixes";
import { PROTECT_TEMPLATES } from "./command-templates-protect";
import { UNIX_TEMPLATES } from "./command-templates-unix";
import type { PrismaClient } from "../src/generated/prisma/client.ts";
import { COMMAND_TEMPLATES } from "./command-templates.ts";

export async function seedBase(prisma: PrismaClient) {
  const roles = [
    { name: "ADMIN" as const, description: "Full control, including users, enrollment, destructive actions and audit" },
    { name: "TECHNICIAN" as const, description: "Monitor and troubleshoot devices, run approved diagnostics" },
    { name: "VIEWER" as const, description: "Read-only access to dashboards and inventory" },
    { name: "STAFF" as const, description: "Staff portal: raise and follow their own tickets" },
  ];
  for (const r of roles) await prisma.role.upsert({ where: { name: r.name }, update: { description: r.description }, create: r });

  const rules = [
    { type: "HIGH_CPU" as const, threshold: 90, durationSec: 300, severity: "WARNING" as const },
    { type: "HIGH_MEMORY" as const, threshold: 90, durationSec: 300, severity: "WARNING" as const },
    { type: "LOW_DISK" as const, threshold: 10, durationSec: 0, severity: "CRITICAL" as const },
    { type: "DEVICE_OFFLINE" as const, threshold: 3, durationSec: 0, severity: "WARNING" as const },
    { type: "SERVICE_STOPPED" as const, threshold: 1, durationSec: 60, severity: "CRITICAL" as const },
    { type: "AGENT_SILENT" as const, threshold: 10, durationSec: 0, severity: "WARNING" as const },
    { type: "DEFENDER_THREAT" as const, threshold: 1, durationSec: 0, severity: "CRITICAL" as const },
    { type: "SECURITY_OFF" as const, threshold: 1, durationSec: 0, severity: "CRITICAL" as const },
    { type: "AGENT_PROBLEM" as const, threshold: 1, durationSec: 0, severity: "WARNING" as const },
    { type: "REMOTE_TOOL" as const, threshold: 1, durationSec: 0, severity: "WARNING" as const },
  ];
  for (const r of rules) await prisma.alertRule.upsert({ where: { type: r.type }, update: {}, create: r });

  for (const t of [...COMMAND_TEMPLATES, ...MORE_TEMPLATES, ...FIX_TEMPLATES, ...PROTECT_TEMPLATES, ...UNIX_TEMPLATES]) {
    await prisma.commandTemplate.upsert({ where: { key: t.key }, update: { ...t, parameters: t.parameters }, create: { ...t, parameters: t.parameters } });
  }

}

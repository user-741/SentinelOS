/**
 * Production-safe seed: roles, default alert rules, the PowerShell command allowlist
 * and the first administrator. Idempotent; never creates devices or telemetry.
 */
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "../scripts/_db.ts";
import { COMMAND_TEMPLATES } from "./command-templates.ts";

const prisma = db();

async function main() {
  const roles = [
    { name: "ADMIN" as const, description: "Full control, including users, enrollment, destructive actions and audit" },
    { name: "TECHNICIAN" as const, description: "Monitor and troubleshoot devices, run approved diagnostics" },
    { name: "VIEWER" as const, description: "Read-only access to dashboards and inventory" },
  ];
  for (const r of roles) await prisma.role.upsert({ where: { name: r.name }, update: { description: r.description }, create: r });

  const rules = [
    { type: "HIGH_CPU" as const, threshold: 90, durationSec: 300, severity: "WARNING" as const },
    { type: "HIGH_MEMORY" as const, threshold: 90, durationSec: 300, severity: "WARNING" as const },
    { type: "LOW_DISK" as const, threshold: 10, durationSec: 0, severity: "CRITICAL" as const },
    { type: "DEVICE_OFFLINE" as const, threshold: 3, durationSec: 0, severity: "WARNING" as const },
    { type: "SERVICE_STOPPED" as const, threshold: 1, durationSec: 60, severity: "CRITICAL" as const },
    { type: "AGENT_SILENT" as const, threshold: 10, durationSec: 0, severity: "WARNING" as const },
  ];
  for (const r of rules) await prisma.alertRule.upsert({ where: { type: r.type }, update: {}, create: r });

  for (const t of COMMAND_TEMPLATES) {
    await prisma.commandTemplate.upsert({ where: { key: t.key }, update: { ...t, parameters: t.parameters }, create: { ...t, parameters: t.parameters } });
  }

  if ((await prisma.user.count()) === 0) {
    const email = (process.env.ADMIN_EMAIL || "admin@sentinelos.local").toLowerCase();
    const generated = !process.env.ADMIN_PASSWORD;
    const password = process.env.ADMIN_PASSWORD || `${randomBytes(12).toString("base64url")}-Aa1!`;
    const admin = await prisma.role.findUniqueOrThrow({ where: { name: "ADMIN" } });
    await prisma.user.create({ data: { email, name: "Administrator", roleId: admin.id, passwordHash: await bcrypt.hash(password, 12) } });
    await prisma.auditLog.create({ data: { action: "user.bootstrap", actorEmail: "system", targetType: "User", success: true, details: { email } } });
    console.log(`\nCreated first administrator: ${email}`);
    if (generated) console.log(`Generated password (shown once, change it after signing in): ${password}\n`);
  } else {
    console.log("Users already exist; administrator bootstrap skipped.");
  }
  console.log("Seed complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

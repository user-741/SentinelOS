/**
 * Production-safe seed: roles, default alert rules, the PowerShell command allowlist
 * and the first administrator. Idempotent; never creates devices or telemetry.
 */
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "../scripts/_db.ts";
import { seedBase } from "./seed-core.ts";

const prisma = db();

async function main() {
  await seedBase(prisma);

  if ((await prisma.user.count()) === 0) {
    const email = (process.env.ADMIN_EMAIL || "admin@sentinelos.local").toLowerCase();
    if (!process.env.ADMIN_PASSWORD && process.env.SENTINEL_SETUP_IN_BROWSER === "true") {
      console.log("No users yet. Open the console to create the first administrator at /setup.");
      return;
    }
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

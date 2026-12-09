/**
 * Create a console user from the command line (useful for recovery).
 * Usage: npm run user:create -- --email jo@example.com --name "Jo Smith" --role TECHNICIAN
 * The password is read from SENTINEL_NEW_PASSWORD or generated and printed once.
 */
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import bcrypt from "bcryptjs";
import { db } from "./_db.ts";
import { validatePasswordStrength } from "../src/lib/auth/password.ts";

const { values } = parseArgs({ options: { email: { type: "string" }, name: { type: "string" }, role: { type: "string", default: "TECHNICIAN" } } });
const prisma = db();

async function main() {
  if (!values.email || !values.name) throw new Error('Usage: npm run user:create -- --email you@example.com --name "Your Name" [--role ADMIN|TECHNICIAN|VIEWER]');
  const role = String(values.role).toUpperCase();
  if (!["ADMIN", "TECHNICIAN", "VIEWER"].includes(role)) throw new Error("Role must be ADMIN, TECHNICIAN or VIEWER");
  const generated = !process.env.SENTINEL_NEW_PASSWORD;
  const password = process.env.SENTINEL_NEW_PASSWORD ?? `${randomBytes(12).toString("base64url")}-Aa1!`;
  const weak = validatePasswordStrength(password);
  if (weak) throw new Error(weak);
  const r = await prisma.role.findUniqueOrThrow({ where: { name: role as "ADMIN" } });
  const email = values.email.toLowerCase();
  await prisma.user.create({ data: { email, name: values.name, roleId: r.id, passwordHash: await bcrypt.hash(password, 12) } });
  await prisma.auditLog.create({ data: { action: "user.create.cli", actorEmail: "cli", targetType: "User", success: true, details: { email, role } } });
  console.log(`Created ${role.toLowerCase()} ${email}`);
  if (generated) console.log(`Password (shown once): ${password}`);
}

main()
  .catch((e) => {
    console.error(e.message ?? e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

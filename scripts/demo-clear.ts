/** Removes every simulated record. Real devices, users and audit history are never touched. */
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "../src/generated/prisma/client.ts";
import { db } from "./_db.ts";
import { GROUP_MARKER } from "./demo-profiles.ts";

export async function clearSimulated(prisma: PrismaClient) {
  await prisma.alert.deleteMany({ where: { isSimulated: true } });
  await prisma.ticket.deleteMany({ where: { isSimulated: true } });
  // Telemetry, inventory and credentials cascade from the device.
  const devices = await prisma.device.deleteMany({ where: { isSimulated: true } });
  await prisma.employee.deleteMany({ where: { isSimulated: true } });
  await prisma.deviceGroup.deleteMany({ where: { description: GROUP_MARKER, devices: { none: {} } } });
  return devices.count;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const prisma = db();
  clearSimulated(prisma)
    .then(async (n) => {
      await prisma.auditLog.create({ data: { action: "demo.clear", actorEmail: "system", success: true, details: { devices: n } } });
      console.log(`Removed ${n} simulated devices and their data.`);
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}

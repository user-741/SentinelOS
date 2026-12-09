import { handler } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { loadDeviceRows } from "@/lib/queries/devices";
import { csvResponse, toCsv } from "@/lib/csv";

export const GET = handler(async () => {
  const user = await requirePermission("reports:export");
  const rows = await loadDeviceRows();
  const extra = new Map((await prisma.device.findMany({ select: { id: true, serialNumber: true, manufacturer: true, model: true, cpuModel: true, totalRamBytes: true, macAddress: true, agentVersion: true, enrolledAt: true } })).map((d) => [d.id, d]));
  const gb = (b: bigint | null | undefined) => (b ? (Number(b) / 1024 ** 3).toFixed(1) : "");
  await audit({ actor: user, action: "export.devices", success: true, details: { rows: rows.length } });
  return csvResponse(
    "devices",
    toCsv(
      ["Hostname", "Status", "Health", "Security", "Owner", "Group", "Tags", "OS", "OS version", "IP address", "MAC", "Manufacturer", "Model", "Serial", "CPU", "RAM (GB)", "CPU %", "Memory %", "Disk used %", "Agent", "Enrolled", "Last check-in"],
      rows.map((r) => {
        const e = extra.get(r.id);
        return [r.hostname, r.status, r.health, r.compliance.replace("_", " "), r.ownerName, r.groupName, r.tags.join(" "), r.osName, r.osVersion, r.ipAddress, e?.macAddress, e?.manufacturer, e?.model, e?.serialNumber, e?.cpuModel, gb(e?.totalRamBytes), r.cpu, r.memory, r.disk, e?.agentVersion, e?.enrolledAt, r.lastSeenAt];
      })
    )
  );
});

/**
 * Creates the demonstration environment: 14 simulated Windows endpoints with 7 days of
 * metric history, inventory, services, events, alerts and tickets.
 * Re-running replaces previous simulated data. Real devices are never touched.
 */
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "../src/generated/prisma/client.ts";
import { db } from "./_db.ts";
import { DEMO_DEVICES, DEMO_EMPLOYEES, GROUP_MARKER, diskBaseFor, rng, sample } from "./demo-profiles.ts";
import { clearSimulated } from "./demo-clear.ts";

const GB = 1024 ** 3;
const DAYS = 7;
const STEP_MIN = 5;

const APPS: [string, string, string][] = [
  ["Microsoft 365 Apps for enterprise - en-us", "16.0.18129.20158", "Microsoft Corporation"],
  ["Microsoft Edge", "131.0.2903.86", "Microsoft Corporation"],
  ["Google Chrome", "131.0.6778.140", "Google LLC"],
  ["Microsoft Teams", "24295.605.3225.8804", "Microsoft Corporation"],
  ["Adobe Acrobat Reader (64-bit)", "24.005.20320", "Adobe"],
  ["7-Zip 24.08 (x64)", "24.08", "Igor Pavlov"],
  ["Zoom Workplace (64-bit)", "6.3.0", "Zoom Video Communications, Inc."],
  ["Notepad++ (64-bit x64)", "8.7.4", "Notepad++ Team"],
  ["Microsoft Visual C++ 2015-2022 Redistributable (x64)", "14.42.34433.0", "Microsoft Corporation"],
  ["SentinelOS Agent", "0.1.0", "SentinelOS"],
];
const ENG_APPS: [string, string, string][] = [
  ["Visual Studio Code", "1.96.2", "Microsoft Corporation"],
  ["Git", "2.47.1", "The Git Development Community"],
  ["Autodesk AutoCAD 2025", "25.0.58.0", "Autodesk"],
  ["Docker Desktop", "4.37.1", "Docker Inc."],
];
const SERVER_APPS: [string, string, string][] = [
  ["Microsoft SQL Server 2022 (64-bit)", "16.0.4155.4", "Microsoft Corporation"],
  ["Windows Admin Center", "2.4.2", "Microsoft Corporation"],
];

const SERVICES: [string, string, string, boolean][] = [
  ["WinDefend", "Microsoft Defender Antivirus Service", "Automatic", true],
  ["mpssvc", "Windows Defender Firewall", "Automatic", true],
  ["EventLog", "Windows Event Log", "Automatic", true],
  ["Dnscache", "DNS Client", "Automatic", true],
  ["wuauserv", "Windows Update", "Manual", false],
  ["BITS", "Background Intelligent Transfer Service", "Manual", false],
  ["Spooler", "Print Spooler", "Automatic", false],
  ["W32Time", "Windows Time", "Manual", false],
  ["LanmanWorkstation", "Workstation", "Automatic", true],
  ["SentinelAgent", "SentinelOS Agent", "Automatic", true],
];

const PROCS = ["System", "svchost.exe", "explorer.exe", "msedge.exe", "OUTLOOK.EXE", "Teams.exe", "MsMpEng.exe", "SearchIndexer.exe", "dwm.exe", "SentinelAgent.exe", "WINWORD.EXE", "EXCEL.EXE", "chrome.exe", "RuntimeBroker.exe", "lsass.exe"];

export async function runDemoSeed(prisma: PrismaClient, log: (msg: string) => void = console.log) {
  log("Clearing previous simulated data…");
  await clearSimulated(prisma);

  const admin = await prisma.user.findFirst({ where: { role: { name: "ADMIN" } }, orderBy: { createdAt: "asc" } });

  const employees: { id: string; email: string }[] = [];
  for (const [i, [name, department, jobTitle]] of DEMO_EMPLOYEES.entries()) {
    const email = `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@demo.sentinelos.local`;
    employees.push(await prisma.employee.create({ data: { name, email, department, jobTitle, isSimulated: true, createdAt: new Date(Date.now() - (60 - i) * 86_400_000) } }));
  }

  const groupIds = new Map<string, string>();
  for (const g of [...new Set(DEMO_DEVICES.map((d) => d.group))]) {
    const existing = await prisma.deviceGroup.findUnique({ where: { name: g } });
    groupIds.set(g, (existing ?? (await prisma.deviceGroup.create({ data: { name: g, description: GROUP_MARKER } }))).id);
  }

  const now = Date.now();
  for (const d of DEMO_DEVICES) {
    const r = rng(d.n * 9973);
    const interval = 60;
    const lastSeen =
      d.profile === "offline" ? new Date(now - (d.n === 7 ? 6 : 52) * 3_600_000) : d.profile === "stale" ? new Date(now - 130_000) : new Date(now - 20_000);
    const diskBase = diskBaseFor(d.profile, d.n);
    const totalDisk = BigInt(d.diskGb) * BigInt(GB);
    const freeDisk = BigInt(Math.round(d.diskGb * GB * (1 - diskBase / 100)));
    const ip = d.group === "Servers" ? `10.20.0.${10 + d.n}` : `10.10.${d.n % 4}.${40 + d.n * 3}`;
    const mac = `00:15:5D:${d.n.toString(16).padStart(2, "0")}:A${d.n % 10}:${(d.n * 17).toString(16).padStart(2, "0").slice(-2)}`.toUpperCase();

    const device = await prisma.device.create({
      data: {
        agentDeviceId: `demo-${d.profile}-${d.n}-${randomUUID().slice(0, 8)}`,
        hostname: d.hostname,
        osName: d.os[0],
        osVersion: d.os[1],
        osBuild: d.os[2],
        cpuModel: d.cpu[0],
        cpuCores: d.cpu[1],
        totalRamBytes: BigInt(d.ramGb) * BigInt(GB),
        totalDiskBytes: totalDisk,
        freeDiskBytes: freeDisk,
        ipAddress: ip,
        macAddress: mac,
        manufacturer: d.maker[0],
        model: d.maker[1],
        serialNumber: `DEMO${(d.n * 7919).toString(36).toUpperCase().padStart(6, "0")}`,
        agentVersion: d.n % 5 === 0 ? "0.0.9" : "0.1.0",
        maintenanceMode: d.profile === "maintenance",
        heartbeatIntervalSec: interval,
        tags: d.tags,
        isSimulated: true,
        enrolledAt: new Date(now - (90 - d.n * 3) * 86_400_000),
        lastSeenAt: lastSeen,
        lastAccessedAt: d.n <= 4 ? new Date(now - d.n * 1_900_000) : null,
        ownerId: d.owner === null ? null : employees[d.owner].id,
        groupId: groupIds.get(d.group),
        status: "ONLINE",
      },
    });

    // Metric history up to the device's last check-in.
    const metrics = [];
    for (let t = now - DAYS * 86_400_000; t <= lastSeen.getTime(); t += STEP_MIN * 60_000) {
      const at = new Date(t);
      const s = sample(d.profile, at, r, diskBase - (now - t) / 86_400_000 * 0.15);
      metrics.push({
        deviceId: device.id,
        collectedAt: at,
        cpuPercent: s.cpu,
        memoryPercent: s.mem,
        memoryUsedBytes: BigInt(Math.round((d.ramGb * GB * s.mem) / 100)),
        diskPercent: s.disk,
        diskFreeBytes: BigInt(Math.round(d.diskGb * GB * (1 - s.disk / 100))),
        netInBytesPerSec: s.netIn,
        netOutBytesPerSec: s.netOut,
        processCount: 140 + Math.round(r() * 60),
      });
    }
    for (let i = 0; i < metrics.length; i += 2000) await prisma.deviceMetric.createMany({ data: metrics.slice(i, i + 2000) });
    await prisma.deviceHeartbeat.create({ data: { deviceId: device.id, receivedAt: lastSeen, agentVersion: "0.1.0", uptimeSec: Math.round(r() * 900_000) } });

    // Inventory
    const apps = [...APPS, ...(d.group === "Engineering" ? ENG_APPS : []), ...(d.group === "Servers" ? SERVER_APPS : [])];
    await prisma.installedApplication.createMany({
      data: apps.map(([name, version, publisher], i) => ({
        deviceId: device.id,
        name,
        version,
        publisher,
        installDate: new Date(now - (200 - i * 9 - d.n) * 86_400_000),
        lastSeenAt: lastSeen,
      })),
    });

    await prisma.windowsService.createMany({
      data: SERVICES.map(([name, displayName, startType, isCritical]) => ({
        deviceId: device.id,
        name,
        displayName,
        startType,
        isCritical,
        state: (d.hostname === "SRV-PRINT-01" && name === "Spooler") || (name === "wuauserv" && d.n % 3 === 0) || name === "BITS" ? "STOPPED" : "RUNNING",
      })),
    });

    const ramBytes = d.ramGb * GB;
    await prisma.processSnapshot.create({
      data: {
        deviceId: device.id,
        collectedAt: lastSeen,
        processes: PROCS.map((name, i) => ({
          pid: 4 + i * 412 + d.n,
          name,
          cpuPercent: Math.round((d.profile === "highcpu" && name === (d.group === "Servers" ? "svchost.exe" : "msedge.exe") ? 71 : r() * 6) * 10) / 10,
          memoryBytes: Math.round(ramBytes * (0.004 + r() * 0.05)),
          user: ["System", "svchost.exe", "lsass.exe", "MsMpEng.exe", "SentinelAgent.exe"].includes(name) ? "SYSTEM" : d.owner === null ? "svc-app" : employees[d.owner].email.split("@")[0],
        })),
      },
    });

    await prisma.networkInterface.createMany({
      data: [
        { deviceId: device.id, name: d.tags.includes("laptop") ? "Wi-Fi" : "Ethernet", macAddress: mac, ipv4: [ip], ipv6: [`fe80::${d.n}a:5dff:fe${d.n}0:${d.n}1`], gateway: ip.replace(/\.\d+$/, ".1"), dnsServers: ["10.20.0.5", "10.20.0.6"], isUp: true, speedMbps: d.tags.includes("laptop") ? 866 : 1000 },
        ...(d.tags.includes("laptop") ? [{ deviceId: device.id, name: "Ethernet", macAddress: mac.replace(/^00/, "02"), isUp: false }] : []),
      ],
    });

    const events: { source: string; eventId: number; level: "INFO" | "WARNING" | "ERROR"; message: string }[] = [
      { source: "Microsoft-Windows-Security-Auditing", eventId: 4624, level: "INFO" as const, message: "An account was successfully logged on." },
      { source: "Service Control Manager", eventId: 7036, level: "INFO" as const, message: "The Windows Update service entered the stopped state." },
    ];
    if (d.n % 4 === 2) events.push({ source: "Microsoft-Windows-Security-Auditing", eventId: 4625, level: "WARNING" as const, message: "An account failed to log on. Reason: unknown user name or bad password." });
    if (d.profile === "lowdisk") events.push({ source: "srv", eventId: 2013, level: "WARNING" as const, message: "The C: disk is at or near capacity. You may need to delete some files." });
    if (d.hostname === "SRV-PRINT-01") events.push({ source: "Service Control Manager", eventId: 7034, level: "ERROR" as const, message: "The Print Spooler service terminated unexpectedly." });
    await prisma.securityEvent.createMany({ data: events.map((e, i) => ({ ...e, deviceId: device.id, occurredAt: new Date(lastSeen.getTime() - (i + 1) * 3_700_000) })) });

    // Alerts that a Phase 3 alert engine would have raised for these conditions.
    const alerts: { type: "HIGH_CPU" | "HIGH_MEMORY" | "LOW_DISK" | "DEVICE_OFFLINE" | "SERVICE_STOPPED"; severity: "WARNING" | "CRITICAL"; title: string; description: string; recommendation: string; ageMin: number }[] = [];
    if (d.profile === "highcpu") alerts.push({ type: "HIGH_CPU", severity: "CRITICAL", title: `Sustained CPU above 90% on ${d.hostname}`, description: "CPU has averaged over 90% for more than 2 hours.", recommendation: "Review top processes; restart the offending application if it is hung.", ageMin: 140 });
    if (d.profile === "highmem") alerts.push({ type: "HIGH_MEMORY", severity: "WARNING", title: `Memory pressure on ${d.hostname}`, description: "Memory usage has stayed above 85%.", recommendation: "Check for memory-heavy processes or consider a RAM upgrade.", ageMin: 75 });
    if (d.profile === "lowdisk") alerts.push({ type: "LOW_DISK", severity: "CRITICAL", title: `Low disk space on ${d.hostname} (C:)`, description: "Less than 5% free on the system drive.", recommendation: "Run Disk Cleanup and clear the Windows Update cache. Do not delete user files.", ageMin: 300 });
    if (d.profile === "offline") alerts.push({ type: "DEVICE_OFFLINE", severity: "WARNING", title: `${d.hostname} stopped checking in`, description: "No heartbeat received for more than 3 intervals.", recommendation: "Confirm the device is powered on and connected to the network.", ageMin: (now - lastSeen.getTime()) / 60_000 - 3 });
    if (d.hostname === "SRV-PRINT-01") alerts.push({ type: "SERVICE_STOPPED", severity: "CRITICAL", title: "Print Spooler stopped on SRV-PRINT-01", description: "Automatic service 'Spooler' is not running.", recommendation: "Restart the Print Spooler service and review System event 7034.", ageMin: 48 });
    for (const { ageMin, ...a } of alerts) {
      await prisma.alert.create({
        data: { ...a, deviceId: device.id, dedupeKey: `${device.id}:${a.type}`, detectedAt: new Date(now - ageMin * 60_000), lastSeenAt: lastSeen, isSimulated: true, occurrences: 1 + Math.floor(r() * 6) },
      });
    }
  }

  // A resolved historical alert so alert history is not only open items.
  const fin = await prisma.device.findFirstOrThrow({ where: { hostname: "FIN-LT-0142", isSimulated: true } });
  await prisma.alert.create({
    data: { deviceId: fin.id, type: "LOW_DISK", severity: "WARNING", status: "RESOLVED", title: "Low disk space on FIN-LT-0142 (C:)", description: "Free space dropped below 10%.", recommendation: "Disk Cleanup removed 14 GB of temporary files.", dedupeKey: `${fin.id}:LOW_DISK`, detectedAt: new Date(now - 4 * 86_400_000), resolvedAt: new Date(now - 4 * 86_400_000 + 3_600_000), isSimulated: true },
  });

  if (admin) {
    const byHost = async (h: string) => (await prisma.device.findFirstOrThrow({ where: { hostname: h, isSimulated: true } })).id;
    const tickets = [
      { title: "Laptop very slow since this morning", description: "Priya's colleague reports Excel freezing on FIN-LT-0157.", priority: "HIGH" as const, status: "IN_PROGRESS" as const, deviceId: await byHost("FIN-LT-0157") },
      { title: "Reception PC says disk is full", description: "Cannot save scanned documents.", priority: "HIGH" as const, status: "OPEN" as const, deviceId: await byHost("REC-PC-0003") },
      { title: "Printing not working on level 2", description: "Jobs stuck in queue for all users.", priority: "CRITICAL" as const, status: "ESCALATED" as const, deviceId: await byHost("SRV-PRINT-01") },
      { title: "New starter laptop setup", description: "Prepare OPS-LT-0007 for a new operations hire.", priority: "LOW" as const, status: "WAITING" as const, deviceId: await byHost("OPS-LT-0007") },
      { title: "Outlook profile corrupted", description: "Rebuilt the Outlook profile.", priority: "MEDIUM" as const, status: "RESOLVED" as const, deviceId: await byHost("HR-LT-0033"), resolution: "Rebuilt Outlook profile; mail syncing again.", resolvedAt: new Date(now - 2 * 86_400_000) },
    ];
    for (const t of tickets) await prisma.ticket.create({ data: { ...t, createdById: admin.id, assigneeId: admin.id, isSimulated: true, createdAt: new Date(now - 5 * 3_600_000) } });
  } else {
    log("No administrator exists yet, so demo tickets were skipped.");
  }

  await prisma.auditLog.create({ data: { action: "demo.seed", actorEmail: "system", success: true, details: { devices: DEMO_DEVICES.length, days: DAYS } } });
  const count = await prisma.deviceMetric.count({ where: { device: { isSimulated: true } } });
  log(`Created ${DEMO_DEVICES.length} simulated devices with ${count.toLocaleString()} metric samples.`);
  return { devices: DEMO_DEVICES.length, metrics: count };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const prisma = db();
  runDemoSeed(prisma)
    .then(() => console.log("Run `npm run demo:simulate` to keep them reporting live, and switch the console to the Simulated environment."))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}

/**
 * Keeps simulated devices reporting so the demo dashboard stays live.
 * It writes only to rows flagged isSimulated=true. Stop with Ctrl+C.
 *
 * Phase 2 note: once the agent ingestion API exists, this simulator will post through the same
 * authenticated endpoint a real agent uses, so the full pipeline is exercised.
 */
import { db } from "./_db.ts";
import { diskBaseFor, rng, sample, type Profile } from "./demo-profiles.ts";

const prisma = db();
const TICK_MS = Number(process.env.SIM_TICK_MS ?? 15_000);
const r = rng(Date.now() & 0xffff);
let tick = 0;

function profileOf(agentDeviceId: string): Profile {
  return (agentDeviceId.split("-")[1] ?? "normal") as Profile;
}

async function step() {
  const devices = await prisma.device.findMany({ where: { isSimulated: true }, select: { id: true, agentDeviceId: true, totalRamBytes: true, totalDiskBytes: true } });
  const now = new Date();
  let reported = 0;
  for (const d of devices) {
    const profile = profileOf(d.agentDeviceId);
    if (profile === "offline") continue;
    // The "stale" device only reports every 10th tick, so it drifts between live and late.
    if (profile === "stale" && tick % 10 !== 0) continue;
    const n = Number(d.agentDeviceId.split("-")[2] ?? 1);
    const s = sample(profile, now, r, diskBaseFor(profile, n));
    const total = Number(d.totalDiskBytes ?? 0n);
    await prisma.$transaction([
      prisma.deviceMetric.create({
        data: {
          deviceId: d.id,
          collectedAt: now,
          cpuPercent: s.cpu,
          memoryPercent: s.mem,
          memoryUsedBytes: d.totalRamBytes ? BigInt(Math.round((Number(d.totalRamBytes) * s.mem) / 100)) : null,
          diskPercent: s.disk,
          diskFreeBytes: total ? BigInt(Math.round(total * (1 - s.disk / 100))) : null,
          netInBytesPerSec: s.netIn,
          netOutBytesPerSec: s.netOut,
          processCount: 150 + Math.round(r() * 40),
        },
      }),
      prisma.deviceHeartbeat.create({ data: { deviceId: d.id, receivedAt: now, agentVersion: "0.1.0" } }),
      prisma.device.update({ where: { id: d.id }, data: { lastSeenAt: now, freeDiskBytes: total ? BigInt(Math.round(total * (1 - s.disk / 100))) : undefined } }),
    ]);
    reported++;
  }
  // Retention for simulated telemetry: 8 days.
  if (tick % 40 === 0) {
    const cutoff = new Date(Date.now() - 8 * 86_400_000);
    await prisma.deviceMetric.deleteMany({ where: { collectedAt: { lt: cutoff }, device: { isSimulated: true } } });
    await prisma.deviceHeartbeat.deleteMany({ where: { receivedAt: { lt: cutoff }, device: { isSimulated: true } } });
  }
  tick++;
  console.log(JSON.stringify({ level: "info", msg: "simulated heartbeat", at: now.toISOString(), reported, devices: devices.length }));
}

async function loop() {
  console.log(`SentinelOS demo simulator: reporting every ${TICK_MS / 1000}s. Ctrl+C to stop.`);
  for (;;) {
    try {
      await step();
    } catch (e) {
      console.error(JSON.stringify({ level: "error", msg: "simulator step failed", err: String(e) }));
    }
    await new Promise((res) => setTimeout(res, TICK_MS));
  }
}

process.on("SIGINT", async () => {
  await prisma.$disconnect();
  process.exit(0);
});

if (process.argv.includes("--once")) step().finally(() => prisma.$disconnect());
else loop();

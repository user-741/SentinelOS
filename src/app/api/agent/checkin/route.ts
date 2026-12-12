import { NextResponse } from "next/server";
import { agentRelayAddress } from "@/lib/relay";
import { prisma } from "@/lib/db";
import { handler, HttpError, parseJson } from "@/lib/api";
import { checkinSchema } from "@/lib/agent-schema";
import { authenticateAgent, recordCheckin } from "@/lib/agent-ingest";
import { rateLimit } from "@/lib/rate-limit";
import { AGENT_VERSION, agentEndpoint } from "@/lib/agent-config";
import { SHELL_AGENT_VERSION } from "@/lib/agent-version";
import { clientIp } from "@/lib/auth/session";
import { portalUrl } from "@/lib/tickets";
import { protectionEnabled, protectionFor } from "@/lib/agent-protection";
import { commandListHash } from "@/lib/command-list";

/** Periodic agent check-in: facts, metrics, optional inventory and security posture. */
export const POST = handler(async (req: Request) => {
  const device = await authenticateAgent(req);
  if (!rateLimit(`checkin:${device.id}`, 30, 60_000).ok) throw new HttpError(429, "Checking in too often");
  const body = await parseJson(req, checkinSchema);
  const from = (await clientIp())?.replace(/^::ffff:/, "") ?? null;
  await recordCheckin(device, body.agentVersion, body.facts, body.metrics, body.inventory, body.posture, body.agentHealth as never, from && /^\d{1,3}(\.\d{1,3}){3}$/.test(from) ? from : null);
  const [pendingJobs, helpdesk, protectOn] = await Promise.all([
    prisma.commandExecution.count({ where: { deviceId: device.id, status: "QUEUED" } }),
    prisma.appSetting.findUnique({ where: { key: "helpdesk" } }),
    protectionEnabled(),
  ]);
  const shortcut = (helpdesk?.value as { staffShortcut?: boolean } | undefined)?.staffShortcut === true;
  const url = portalUrl();
  return NextResponse.json({
    heartbeatIntervalSec: device.heartbeatIntervalSec,
    maintenanceMode: device.maintenanceMode,
    pendingJobs,
    latestAgentVersion: (body.facts.platform ?? "windows") === "windows" ? AGENT_VERSION : SHELL_AGENT_VERSION,
    // "Get IT help": trust the desktop app's portal certificate and add a shortcut, or remove both.
    // The console's current addresses (new IP, VPN). The agent adds them to its list; the pin stays the same.
    servers: agentEndpoint()?.urls ?? [],
    // Where to reach this console from any other network: a SentinelOS Relay, or null when there is none.
    // The PC still pins the console's certificate inside the relay, so the relay can't read or change anything.
    relay: await agentRelayAddress(),
    // The current signed list of approved scripts. Agents only run scripts that are in it.
    commandsHash: commandListHash(),
    // Agents that support it wait on /api/agent/wait between check-ins, so commands start in seconds.
    listen: true,
    // Agent protection (Windows): lock the agent, and the hash it checks a removal code against.
    protection: await protectionFor({ ...device, platform: body.facts.platform ?? device.platform }, protectOn),
    portal: shortcut && url ? { enabled: true, url, cert: process.env.SENTINEL_PORTAL_CERT || null } : { enabled: false },
    // Ask for a full inventory every hour (it feeds the change timeline), or immediately if we have none yet.
    inventoryWanted:
      !body.inventory &&
      (!device.postureAt ||
      Date.now() - device.postureAt.getTime() > 3_600_000 ||
      (!!device.inventoryRequestedAt && device.inventoryRequestedAt > device.postureAt)),
  });
});

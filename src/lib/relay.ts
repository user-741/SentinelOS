import "server-only";
import { prisma } from "@/lib/db";
import { agentRelayUrl, normaliseRelayUrl, relayIdFromPin } from "@/lib/relay-url";

export type RelayStatus = { state: "off" | "connecting" | "connected" | "error"; url: string; id: string; error: string | null; since: string };

/** The relay set in Settings and what the desktop app last reported about its connection. */
export async function relaySettings() {
  const [setting, status] = await Promise.all([prisma.appSetting.findUnique({ where: { key: "relay" } }), prisma.appSetting.findUnique({ where: { key: "relayStatus" } })]);
  const url = normaliseRelayUrl(String((setting?.value as { url?: string } | null)?.url ?? "")) ?? null;
  return { url, status: (status?.value as RelayStatus | null) ?? null };
}

/** The relay address agents should use, or null when no relay is set or the console has no gateway key. */
export async function agentRelayAddress() {
  const pin = (process.env.SENTINEL_AGENT_PUBKEY ?? "").trim();
  if (!pin) return null;
  const { url } = await relaySettings();
  return url ? agentRelayUrl(url, relayIdFromPin(pin)) : null;
}

/** Remote Desktop helpers. Pure, so they can be unit-tested. */
import { remoteAddresses, type Address, type Choice } from "@/lib/network";

export type RdpState = { available: false; reason: string } | { available: true; enabled: boolean; port: number; address: string | null; choices: Choice[] };

export function rdpState(d: { osName: string; ipAddress: string | null; posture: unknown; addresses?: unknown; vpnName?: string | null; lastSeenFrom?: string | null; platform?: string }, local: { address: string; prefix: number }[] = []): RdpState {
  if (d.platform && d.platform !== "windows") return { available: false, reason: "Remote Desktop here is for Windows PCs. For Linux and Mac, use SSH or Screen Sharing over your network or VPN." };
  if (/\bHome\b/i.test(d.osName)) return { available: false, reason: `${d.osName} can't accept Remote Desktop connections. Use remote control (above) instead: it works on Home.` };
  const r = (d.posture as { remoteDesktop?: { enabled?: boolean | null; port?: number | null } } | null)?.remoteDesktop;
  const choices = remoteAddresses({ ipAddress: d.ipAddress, addresses: Array.isArray(d.addresses) ? (d.addresses as Address[]) : null, seenFrom: d.lastSeenFrom, vpnName: d.vpnName }, local);
  return { available: true, enabled: r?.enabled === true, port: r?.port && r.port > 0 && r.port < 65536 ? r.port : 3389, address: choices[0]?.address ?? null, choices };
}

/**
 * A .rdp file for Windows' Remote Desktop Connection (mstsc). It asks for the PC's sign-in each time.
 * Through SentinelOS it points at a port on this computer that only leads to that PC: SentinelOS has
 * already checked the PC's identity, so Remote Desktop's own name check (which can't match 127.0.0.1)
 * is skipped, and a dropped connection is started again from SentinelOS rather than reconnecting.
 */
export function rdpFile(address: string, port: number, opts: { tunnel?: boolean } = {}) {
  const host = port === 3389 ? address : `${address}:${port}`;
  return [
    `full address:s:${host}`,
    "prompt for credentials:i:1",
    `authentication level:i:${opts.tunnel ? 0 : 2}`,
    "enablecredsspsupport:i:1",
    "screen mode id:i:2",
    "use multimon:i:0",
    "redirectclipboard:i:1",
    "redirectprinters:i:0",
    "redirectdrives:i:0",
    "audiomode:i:0",
    `autoreconnection enabled:i:${opts.tunnel ? 0 : 1}`,
    "",
  ].join("\r\n");
}

/** Safe file name for a host name. */
export const rdpFileName = (hostname: string) => `${hostname.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 60) || "pc"}.rdp`;

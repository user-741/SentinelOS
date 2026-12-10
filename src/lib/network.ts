/**
 * Which address to use for a PC: its office network address when the console is on the same
 * network, otherwise its private VPN address (Tailscale, Headscale, NetBird, ZeroTier, WireGuard).
 * Pure, so it can be tested.
 */
export type Address = { ip: string; iface?: string | null };
export type Kind = "lan" | "vpn" | "public" | "other";

const toNum = (ip: string) => ip.split(".").reduce((n, o) => n * 256 + Number(o), 0);
const inRange = (ip: string, base: string, bits: number) => {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return ((toNum(ip) & mask) >>> 0) === ((toNum(base) & mask) >>> 0);
};

const VPN_IFACE = /tailscale|zerotier|wireguard|^wg\d|netbird|^wt\d|headscale|openvpn|nebula|^utun|^tun\d|^tap/i;
export const VPN_NAME = (iface?: string | null, ip?: string) => {
  if (iface && /tailscale/i.test(iface)) return "Tailscale";
  if (iface && /zerotier/i.test(iface)) return "ZeroTier";
  if (iface && /netbird|^wt\d/i.test(iface)) return "NetBird";
  if (iface && /wireguard|^wg\d/i.test(iface)) return "WireGuard";
  if (ip && inRange(ip, "100.64.0.0", 10)) return "VPN";
  return "VPN";
};

export function classify(a: Address): Kind {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(a.ip)) return "other";
  // Tailscale and Headscale hand out 100.64.0.0/10 (carrier-grade NAT space, never used on office LANs in practice).
  if ((a.iface && VPN_IFACE.test(a.iface)) || inRange(a.ip, "100.64.0.0", 10)) return "vpn";
  if (inRange(a.ip, "10.0.0.0", 8) || inRange(a.ip, "172.16.0.0", 12) || inRange(a.ip, "192.168.0.0", 16)) return "lan";
  if (inRange(a.ip, "127.0.0.0", 8) || inRange(a.ip, "169.254.0.0", 16)) return "other";
  return "public";
}

/** True when two addresses share a network, given the console's own interface and its prefix length. */
export function sameNetwork(ip: string, local: { address: string; prefix: number }[]) {
  return local.some((l) => l.prefix > 0 && l.prefix <= 32 && inRange(ip, l.address, l.prefix));
}

export type Choice = { address: string; kind: Kind; label: string; reason: string };

/**
 * Picks the address Remote Desktop should use, and offers the others.
 * `seenFrom` is the address its last check-in came from; `local` are the console's own networks.
 */
export function remoteAddresses(d: { ipAddress: string | null; addresses?: Address[] | null; seenFrom?: string | null; vpnName?: string | null }, local: { address: string; prefix: number }[]): Choice[] {
  const all: Address[] = [...(d.addresses ?? [])];
  if (d.ipAddress && !all.some((a) => a.ip === d.ipAddress)) all.unshift({ ip: d.ipAddress });
  const lan = all.filter((a) => classify(a) === "lan");
  const vpn = all.filter((a) => classify(a) === "vpn");
  const onOfficeNetwork = lan.some((a) => sameNetwork(a.ip, local));
  const cameOverVpn = !!d.seenFrom && classify({ ip: d.seenFrom }) === "vpn";
  const out: Choice[] = [];
  const vpnChoices: Choice[] = vpn.map((a) => ({
    address: d.vpnName && classify(a) === "vpn" ? d.vpnName : a.ip,
    kind: "vpn",
    label: `${VPN_NAME(a.iface, a.ip)} (${d.vpnName ?? a.ip})`,
    reason: cameOverVpn ? "It last reached SentinelOS over the VPN." : "It isn't on the same network as this computer, so its VPN address is used.",
  }));
  const lanChoices: Choice[] = lan.map((a) => ({ address: a.ip, kind: "lan", label: `Local network (${a.ip})`, reason: onOfficeNetwork ? "It's on the same network as this computer." : "Its office network address. This only works on the same network or through a VPN that routes it." }));
  if (vpnChoices.length && (cameOverVpn || !onOfficeNetwork)) out.push(...vpnChoices, ...lanChoices);
  else out.push(...lanChoices, ...vpnChoices);
  for (const a of all.filter((x) => classify(x) === "public")) out.push({ address: a.ip, kind: "public", label: `Public address (${a.ip})`, reason: "A public address. Remote Desktop should never be open to the internet, so only use this through a VPN." });
  // De-duplicate by address, keeping the first (preferred) entry.
  return out.filter((c, i) => out.findIndex((x) => x.address === c.address) === i);
}

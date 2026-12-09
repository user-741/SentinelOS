/** Remote Desktop helpers. Pure, so they can be unit-tested. */
export type RdpState = { available: false; reason: string } | { available: true; enabled: boolean; port: number; address: string | null };

export function rdpState(d: { osName: string; ipAddress: string | null; posture: unknown }): RdpState {
  if (/\bHome\b/i.test(d.osName)) return { available: false, reason: `${d.osName} can't accept Remote Desktop connections. Use Quick Assist (built into Windows) to help the user instead.` };
  const r = (d.posture as { remoteDesktop?: { enabled?: boolean | null; port?: number | null } } | null)?.remoteDesktop;
  return { available: true, enabled: r?.enabled === true, port: r?.port && r.port > 0 && r.port < 65536 ? r.port : 3389, address: d.ipAddress };
}

/** A .rdp file for Windows' Remote Desktop Connection (mstsc). It asks for the PC's sign-in each time. */
export function rdpFile(address: string, port: number) {
  const host = port === 3389 ? address : `${address}:${port}`;
  return [
    `full address:s:${host}`,
    "prompt for credentials:i:1",
    "authentication level:i:2",
    "enablecredsspsupport:i:1",
    "screen mode id:i:2",
    "use multimon:i:0",
    "redirectclipboard:i:1",
    "redirectprinters:i:0",
    "redirectdrives:i:0",
    "audiomode:i:0",
    "autoreconnection enabled:i:1",
    "",
  ].join("\r\n");
}

/** Safe file name for a host name. */
export const rdpFileName = (hostname: string) => `${hostname.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 60) || "pc"}.rdp`;

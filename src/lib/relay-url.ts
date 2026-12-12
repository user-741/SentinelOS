/** Helpers shared by the console and the desktop app for the SentinelOS Relay. No server-only imports. */

/** Accepts only a plain https:// address (http:// only for this computer, for tests). */
export function normaliseRelayUrl(input: string): string | null {
  try {
    const u = new URL(input.trim());
    const local = u.hostname === "127.0.0.1" || u.hostname === "localhost";
    if (!(u.protocol === "https:" || (u.protocol === "http:" && local))) return null;
    if (u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

/** A console's relay address: the first 128 bits of the SHA-256 of its gateway public key, in hex. */
export function relayIdFromPin(pubkeyPinBase64: string) {
  return Buffer.from(pubkeyPinBase64, "base64").toString("hex").slice(0, 32);
}

/** wss://… address agents use to reach a console through the relay. */
export function agentRelayUrl(base: string, id: string) {
  return `${base.replace(/^http/, "ws").replace(/\/+$/, "")}/agent/${id}`;
}

/**
 * DNS-rebinding defence: a web page can make the browser send its own domain to 127.0.0.1, so
 * the desktop console only answers requests addressed to this computer. Server installs list
 * their public host names in SENTINEL_ALLOWED_HOSTS (comma separated); if unset, any host is allowed.
 */
const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]"]);
export function hostAllowed(hostHeader: string | null, env: Record<string, string | undefined> = process.env) {
  const host = (hostHeader ?? "").toLowerCase().replace(/:\d+$/, "");
  if (LOCAL.has(host)) return true;
  if (env.SENTINEL_DESKTOP === "1") return false;
  const list = (env.SENTINEL_ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  return list.length === 0 || list.includes(host);
}


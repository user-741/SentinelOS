import "server-only";
import type { AgentEndpoint } from "@/lib/agent-command";

/**
 * Where agents reach this console.
 * - Desktop app: set by the app (its built-in HTTPS gateway with a pinned self-signed certificate).
 * - Server deployments: set SENTINEL_AGENT_URLS to your public HTTPS address (trusted certificate, no pin).
 */
export function agentEndpoint(): AgentEndpoint | null {
  const urls = (process.env.SENTINEL_AGENT_URLS ?? "")
    .split(",")
    .map((u) => u.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  if (urls.length === 0) return null;
  const fp = (process.env.SENTINEL_AGENT_FINGERPRINT ?? "").trim().toUpperCase();
  return { urls, fingerprint: fp || null };
}

export const isDesktopApp = () => process.env.SENTINEL_DESKTOP === "1";

export { APP_VERSION as AGENT_VERSION } from "@/lib/version";

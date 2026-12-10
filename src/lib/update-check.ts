import "server-only";
import { prisma } from "@/lib/db";
import { APP_VERSION } from "@/lib/version";
import { isNewer } from "@/lib/version-compare";

export const RELEASES_URL = "https://github.com/user-741/SentinelOS/releases";
const API = "https://api.github.com/repos/user-741/SentinelOS/releases/latest";
const EVERY_MS = 6 * 3_600_000;

export type UpdateStatus = { enabled: boolean; current: string; latest: string | null; url: string; available: boolean; checkedAt: string | null };

let cache: { at: number; latest: string | null; url: string } | null = null;
let inflight: Promise<unknown> | null = null;

export async function updateCheckEnabled() {
  if (process.env.SENTINEL_UPDATE_CHECK === "0") return false;
  const row = await prisma.appSetting.findUnique({ where: { key: "updateCheck" } });
  return row ? (row.value as { enabled?: boolean }).enabled !== false : true;
}

async function refresh() {
    try {
      const res = await fetch(API, { headers: { accept: "application/vnd.github+json", "user-agent": `SentinelOS/${APP_VERSION}` }, signal: AbortSignal.timeout(5000), cache: "no-store" });
      if (res.ok) {
        const j = (await res.json()) as { tag_name?: string; html_url?: string; draft?: boolean; prerelease?: boolean };
        const v = (j.tag_name ?? "").replace(/^v/, "");
        cache = { at: Date.now(), latest: /^\d+\.\d+\.\d+$/.test(v) && !j.draft && !j.prerelease ? v : null, url: j.html_url ?? RELEASES_URL };
      } else cache = { at: Date.now(), latest: null, url: RELEASES_URL };
    } catch {
      // Offline or blocked: try again in 30 minutes.
      cache = { at: Date.now() - EVERY_MS + 30 * 60_000, latest: null, url: RELEASES_URL };
    }
}

/**
 * The latest release on GitHub, checked at most every 6 hours. Never waits on the network:
 * a stale or missing answer starts a check in the background and returns what's known now.
 * Pass wait=true (Settings > About) to wait for a fresh answer.
 */
export async function updateStatus(wait = false): Promise<UpdateStatus> {
  const enabled = await updateCheckEnabled();
  if (!enabled) return { enabled, current: APP_VERSION, latest: null, url: RELEASES_URL, available: false, checkedAt: null };
  if (!cache || Date.now() - cache.at > EVERY_MS) {
    inflight ??= refresh().finally(() => (inflight = null));
    if (wait) await inflight;
  }
  if (!cache) return { enabled, current: APP_VERSION, latest: null, url: RELEASES_URL, available: false, checkedAt: null };
  const latest = cache.latest;
  return { enabled, current: APP_VERSION, latest, url: cache.url, available: !!latest && isNewer(latest, APP_VERSION), checkedAt: new Date(cache.at).toISOString() };
}

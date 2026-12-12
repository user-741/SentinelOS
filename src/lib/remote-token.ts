/**
 * Passes for a remote-control session. The console makes two for each session, one for the PC and
 * one for the technician's viewer, signed with a secret the desktop app creates at every start and
 * shares only with its own relay. The relay pairs the two by session id and lets each pass be used
 * once. Pure (node:crypto only), so the relay in the desktop app can use it too.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** agent and viewer: remote control. fwd-agent and fwd-local: Remote Desktop through SentinelOS. */
export type RemoteRole = "agent" | "viewer" | "fwd-agent" | "fwd-local";
export type RemotePass = { s: string; d: string; r: RemoteRole; e: number; n: string };

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export function signPass(secret: string, p: Omit<RemotePass, "n">): string {
  const body = b64(JSON.stringify({ ...p, n: randomBytes(9).toString("base64url") }));
  return `${body}.${b64(createHmac("sha256", secret).update(body).digest())}`;
}

/** The pass if it is genuine, unexpired and for this role; otherwise null. */
export function verifyPass(secret: string, token: string, role: RemoteRole, now = Date.now()): RemotePass | null {
  if (typeof token !== "string" || token.length > 600) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const want = createHmac("sha256", secret).update(body).digest();
  const got = Buffer.from(mac, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as RemotePass;
    if (p.r !== role || typeof p.s !== "string" || typeof p.d !== "string" || typeof p.e !== "number" || p.e < now) return null;
    return p;
  } catch {
    return null;
  }
}

/** Longest a session can last. The PC's helper stops itself at the same limit. */
export const SESSION_MAX_MINUTES = 60;
/** How long a pass can wait to be used: the PC collects its command at its next check-in. */
export const PASS_VALID_MS = 5 * 60_000;

/**
 * The name the person at the PC sees on the "your screen is being shared" banner, as the session
 * command's parameter: letters, digits, dots and dashes, with underscores for spaces.
 */
export function bannerName(name: string | null | undefined): string {
  const clean = (name ?? "").normalize("NFKD").replace(/[^A-Za-z0-9 .-]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
  return (clean || "your IT team").replace(/ /g, "_");
}

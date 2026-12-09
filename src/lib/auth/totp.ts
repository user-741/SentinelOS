/**
 * Two-step sign-in with an authenticator app (RFC 6238 time-based codes: SHA-1, 30 seconds,
 * 6 digits, which every common app supports: Microsoft Authenticator, Google Authenticator,
 * Authy, 1Password, Bitwarden). Keys are stored encrypted with AES-256-GCM using SENTINEL_DATA_KEY.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const STEP_SECONDS = 30;
/** Accept the previous and next code too, for clocks that are slightly out. */
const WINDOW = 1;

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new 160-bit key, base32 encoded, as authenticator apps expect. */
export const generateSecret = () => base32Encode(randomBytes(20));

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS);

/** The 6-digit code for a key at a given time step (RFC 4226 dynamic truncation). */
export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
}

/**
 * Checks a code. Returns the matching time step, or null. A step at or before `lastStep`
 * is refused, so a code that was already used (or an older one) can't be replayed.
 */
export function verifyTotp(secret: string, code: string, lastStep?: number | null, now = Date.now()): number | null {
  const c = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return null;
  const step = currentStep(now);
  for (let i = -WINDOW; i <= WINDOW; i++) {
    const s = step + i;
    if (lastStep !== null && lastStep !== undefined && s <= lastStep) continue;
    const a = Buffer.from(totpCode(secret, s));
    if (timingSafeEqual(a, Buffer.from(c))) return s;
  }
  return null;
}

export function otpauthUri(secret: string, account: string, issuer = "SentinelOS") {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
}

/* ---------- recovery codes ---------- */

const RC_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i
export const RECOVERY_CODE_COUNT = 10;

/** Ten one-time codes like "k7m2q-x9p4t". Shown once; only hashes are stored. */
export function generateRecoveryCodes(): string[] {
  const one = () => Array.from({ length: 10 }, () => RC_ALPHABET[randomInt(RC_ALPHABET.length)]).join("");
  return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const s = one();
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}

export const normaliseRecoveryCode = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export const hashRecoveryCode = (s: string) => createHash("sha256").update(normaliseRecoveryCode(s)).digest("hex");

/** Returns the remaining hashes if the code matches one, otherwise null. */
export function useRecoveryCode(hashes: string[], code: string): string[] | null {
  if (normaliseRecoveryCode(code).length !== 10) return null;
  const h = hashRecoveryCode(code);
  const i = hashes.findIndex((x) => x.length === h.length && timingSafeEqual(Buffer.from(x), Buffer.from(h)));
  return i === -1 ? null : hashes.filter((_, j) => j !== i);
}

/* ---------- encryption at rest ---------- */

export class MissingDataKeyError extends Error {
  constructor() {
    super("Two-step sign-in needs SENTINEL_DATA_KEY to be set on the server.");
  }
}

function key(): Buffer {
  const raw = process.env.SENTINEL_DATA_KEY;
  if (!raw) throw new MissingDataKeyError();
  const k = Buffer.from(raw, "base64");
  if (k.length !== 32) throw new Error("SENTINEL_DATA_KEY must be 32 bytes, base64 encoded.");
  return k;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${data.toString("base64url")}`;
}

/** Returns null if the value can't be decrypted (for example, a database restored on another PC). */
export function decryptSecret(stored: string): string | null {
  const [v, iv, tag, data] = stored.split(".");
  if (v !== "v1" || !iv || !tag || !data) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch (e) {
    if (e instanceof MissingDataKeyError) throw e;
    return null;
  }
}

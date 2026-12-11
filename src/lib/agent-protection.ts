/**
 * Agent protection: on Windows PCs the agent locks its files and scheduled tasks so administrators
 * on the PC can't change or remove them, reports any tampering, and can only be removed on the PC
 * with that PC's removal code. Removing the PC in SentinelOS always works.
 */
import { pbkdf2Sync, randomInt } from "node:crypto";
import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/auth/totp";

export const CODE_ITERATIONS = 100_000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I, easy to read out

/** A new removal code such as "7KQ2-M9XD-4TPA" (60 bits). */
export function newRemovalCode(): string {
  const chars = Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
}

/** Ignores case, spaces and dashes, so a code read out over the phone still works. */
export function normaliseCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Must match Test-RemovalCode in public/agent/agent.ps1 (Rfc2898DeriveBytes: PBKDF2 with HMAC-SHA1). */
export function removalHash(code: string, salt: string, iterations = CODE_ITERATIONS): string {
  return pbkdf2Sync(normaliseCode(code), salt, iterations, 32, "sha1").toString("hex");
}

/** On unless an administrator turned it off in Settings. */
export async function protectionEnabled(): Promise<boolean> {
  const row = await prisma.appSetting.findUnique({ where: { key: "agentProtection" } });
  return (row?.value as { enabled?: boolean } | undefined)?.enabled !== false;
}

type ProtectedDevice = { id: string; platform: string; removalCode: string | null; removalHash: string | null };

/** What the check-in tells the agent. Creates the PC's removal code the first time. */
export async function protectionFor(device: ProtectedDevice, enabled: boolean) {
  if (device.platform !== "windows") return undefined;
  if (!enabled) return { enabled: false };
  let hash = device.removalHash;
  if (!device.removalCode || !hash) {
    const code = newRemovalCode();
    hash = removalHash(code, device.id);
    await prisma.device.update({ where: { id: device.id }, data: { removalCode: encryptSecret(code), removalHash: hash } });
  }
  return { enabled: true, salt: device.id, hash, iterations: CODE_ITERATIONS };
}

/** The PC's removal code, for administrators. Null if it hasn't checked in since protection was on. */
export function readRemovalCode(encrypted: string | null): string | null {
  if (!encrypted) return null;
  try {
    return decryptSecret(encrypted);
  } catch {
    return null;
  }
}

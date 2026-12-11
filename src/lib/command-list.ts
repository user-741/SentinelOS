import "server-only";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

let cached: { hash: string | null } | null = null;

/**
 * SHA-256 of the signed list of approved scripts (public/agent/commands.json, carriage returns
 * removed). Agents compare it with their copy and download the new list when it changes.
 */
export function commandListHash(): string | null {
  if (cached) return cached.hash;
  try {
    const text = fs.readFileSync(path.join(process.cwd(), "public", "agent", "commands.json"), "utf8").replace(/\r/g, "");
    cached = { hash: createHash("sha256").update(text, "utf8").digest("hex") };
  } catch {
    cached = { hash: null };
  }
  return cached.hash;
}

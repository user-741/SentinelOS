import { describe, expect, it, vi } from "vitest";
import { pbkdf2Sync } from "node:crypto";
import { readFileSync } from "node:fs";

vi.mock("@/lib/db", () => ({ prisma: {} }));
import { newRemovalCode, normaliseCode, removalHash, CODE_ITERATIONS } from "@/lib/agent-protection";

describe("agent removal codes", () => {
  it("are three groups of four easy-to-read characters", () => {
    for (let i = 0; i < 50; i++) expect(newRemovalCode()).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  });
  it("ignore case, spaces and dashes", () => {
    expect(normaliseCode(" 7kq2-m9xd 4tpa ")).toBe("7KQ2M9XD4TPA");
    expect(removalHash("7kq2 m9xd-4tpa", "device-salt-1", 10)).toBe(removalHash("7KQ2-M9XD-4TPA", "device-salt-1", 10));
  });
  it("hash like the agent does (PBKDF2, HMAC-SHA1, 32 bytes, hex)", () => {
    expect(removalHash("AB12-CD34-EF56", "salt-of-the-device", 1000)).toBe(pbkdf2Sync("AB12CD34EF56", "salt-of-the-device", 1000, 32, "sha1").toString("hex"));
    expect(removalHash("AB12-CD34-EF56", "salt-of-the-device", 1000)).not.toBe(removalHash("AB12-CD34-EF57", "salt-of-the-device", 1000));
    expect(CODE_ITERATIONS).toBeGreaterThanOrEqual(100_000);
  });
  it("the agent checks the code the same way", () => {
    const agent = readFileSync("public/agent/agent.ps1", "utf8");
    expect(agent).toContain("ToUpperInvariant() -replace '[^A-Z0-9]', ''");
    expect(agent).toContain("Rfc2898DeriveBytes($norm, [Text.Encoding]::UTF8.GetBytes([string]$p.salt), [int]$p.iterations)");
    expect(agent).toContain("$kdf.GetBytes(32)");
  });
  it("the desktop gateway lets agents reach the new endpoints", () => {
    const gw = readFileSync("desktop/src/gateway.ts", "utf8");
    expect(gw).toMatch(/enroll-check\|checkin\|goodbye/);
  });
});

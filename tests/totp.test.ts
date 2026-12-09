import { beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import {
  base32Decode,
  base32Encode,
  currentStep,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateSecret,
  hashRecoveryCode,
  otpauthUri,
  totpCode,
  useRecoveryCode,
  verifyTotp,
} from "@/lib/auth/totp";

// RFC 6238 appendix B test key ("12345678901234567890" in ASCII), SHA-1.
const RFC_KEY = base32Encode(Buffer.from("12345678901234567890"));

describe("TOTP codes", () => {
  it("matches the RFC 6238 test vectors (last 6 digits)", () => {
    expect(totpCode(RFC_KEY, Math.floor(59 / 30))).toBe("287082");
    expect(totpCode(RFC_KEY, Math.floor(1111111109 / 30))).toBe("081804");
    expect(totpCode(RFC_KEY, Math.floor(1234567890 / 30))).toBe("005924");
    expect(totpCode(RFC_KEY, Math.floor(2000000000 / 30))).toBe("279037");
  });
  it("round-trips base32", () => {
    const b = randomBytes(20);
    expect(base32Decode(base32Encode(b)).equals(b)).toBe(true);
    expect(generateSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });
  it("accepts the current code and one step either side, nothing further", () => {
    const now = 1_765_000_000_000;
    const s = currentStep(now);
    expect(verifyTotp(RFC_KEY, totpCode(RFC_KEY, s), null, now)).toBe(s);
    expect(verifyTotp(RFC_KEY, totpCode(RFC_KEY, s - 1), null, now)).toBe(s - 1);
    expect(verifyTotp(RFC_KEY, totpCode(RFC_KEY, s + 1), null, now)).toBe(s + 1);
    expect(verifyTotp(RFC_KEY, totpCode(RFC_KEY, s - 3), null, now)).toBeNull();
  });
  it("refuses a code that was already used", () => {
    const now = 1_765_000_000_000;
    const s = currentStep(now);
    expect(verifyTotp(RFC_KEY, totpCode(RFC_KEY, s), s, now)).toBeNull();
    expect(verifyTotp(RFC_KEY, totpCode(RFC_KEY, s - 1), s, now)).toBeNull();
  });
  it("accepts a code typed with a space and rejects junk", () => {
    const now = 1_765_000_000_000;
    const c = totpCode(RFC_KEY, currentStep(now));
    expect(verifyTotp(RFC_KEY, `${c.slice(0, 3)} ${c.slice(3)}`, null, now)).not.toBeNull();
    expect(verifyTotp(RFC_KEY, "abcdef", null, now)).toBeNull();
    expect(verifyTotp(RFC_KEY, "12345", null, now)).toBeNull();
  });
  it("builds an authenticator link", () => {
    const u = otpauthUri("ABCD", "latif@example.org");
    expect(u).toBe("otpauth://totp/SentinelOS%3Alatif%40example.org?secret=ABCD&issuer=SentinelOS&algorithm=SHA1&digits=6&period=30");
  });
});

describe("recovery codes", () => {
  it("generates ten readable, unique codes", () => {
    const c = generateRecoveryCodes();
    expect(c).toHaveLength(10);
    expect(new Set(c).size).toBe(10);
    for (const x of c) expect(x).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
  });
  it("each code works once, however it is typed", () => {
    const c = generateRecoveryCodes();
    const hashes = c.map(hashRecoveryCode);
    const left = useRecoveryCode(hashes, c[3].toUpperCase().replace("-", " "));
    expect(left).toHaveLength(9);
    expect(useRecoveryCode(left!, c[3])).toBeNull();
    expect(useRecoveryCode(hashes, "wrong-codes")).toBeNull();
  });
});

describe("secret encryption", () => {
  beforeAll(() => {
    process.env.SENTINEL_DATA_KEY = randomBytes(32).toString("base64");
  });
  it("encrypts and decrypts", () => {
    const e = encryptSecret("JBSWY3DPEHPK3PXP");
    expect(e).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decryptSecret(e)).toBe("JBSWY3DPEHPK3PXP");
  });
  it("returns null with a different key, as after restoring on another PC", () => {
    const e = encryptSecret("JBSWY3DPEHPK3PXP");
    process.env.SENTINEL_DATA_KEY = randomBytes(32).toString("base64");
    expect(decryptSecret(e)).toBeNull();
  });
  it("detects tampering", () => {
    const e = encryptSecret("JBSWY3DPEHPK3PXP");
    const parts = e.split(".");
    parts[3] = Buffer.from("XXXXXXXXXXXXXXXX").toString("base64url");
    expect(decryptSecret(parts.join("."))).toBeNull();
  });
});

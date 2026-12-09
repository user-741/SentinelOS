import { beforeEach, describe, expect, it } from "vitest";
import { rateLimit, resetRateLimits } from "@/lib/rate-limit";

describe("rateLimit", () => {
  beforeEach(() => resetRateLimits());
  it("allows up to the limit then blocks", () => {
    for (let i = 0; i < 3; i++) expect(rateLimit("k", 3, 1000, 0).ok).toBe(true);
    const r = rateLimit("k", 3, 1000, 0);
    expect(r.ok).toBe(false);
    expect(r.retryAfterSec).toBe(1);
  });
  it("resets after the window", () => {
    for (let i = 0; i < 4; i++) rateLimit("k", 3, 1000, 0);
    expect(rateLimit("k", 3, 1000, 1001).ok).toBe(true);
  });
  it("keeps keys independent", () => {
    for (let i = 0; i < 4; i++) rateLimit("a", 3, 1000, 0);
    expect(rateLimit("b", 3, 1000, 0).ok).toBe(true);
  });
});

describe("clearRateLimit", () => {
  it("resets a key immediately", async () => {
    const { clearRateLimit } = await import("@/lib/rate-limit");
    for (let i = 0; i < 5; i++) rateLimit("c", 3, 60_000, 0);
    clearRateLimit("c");
    expect(rateLimit("c", 3, 60_000, 0).ok).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import manifest from "@/app/manifest";

describe("installable app manifest", () => {
  const m = manifest();
  it("meets the browser install criteria", () => {
    expect(m.name).toBeTruthy();
    expect(m.start_url).toBe("/");
    expect(m.display).toBe("standalone");
    const sizes = (m.icons ?? []).map((i) => i.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
  });
  it("references icons that exist", () => {
    for (const i of m.icons ?? []) expect(existsSync(`public${i.src}`)).toBe(true);
  });
  it("service worker never caches API responses or pages", () => {
    const sw = readFileSync("public/sw.js", "utf8");
    expect(sw).not.toMatch(/put\(req[^)]*\)\s*;?\s*\/\/.*api/i);
    expect(sw).toContain('req.mode === "navigate"');
    expect(sw).toContain('url.pathname.startsWith("/_next/static/")');
  });
});

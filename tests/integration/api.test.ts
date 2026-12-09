/**
 * End-to-end API checks against a running SentinelOS server.
 * Skipped unless TEST_BASE_URL, TEST_ADMIN_EMAIL and TEST_ADMIN_PASSWORD are set:
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... npm test
 */
import { describe, expect, it } from "vitest";

const BASE = process.env.TEST_BASE_URL;
const EMAIL = process.env.TEST_ADMIN_EMAIL;
const PASSWORD = process.env.TEST_ADMIN_PASSWORD;
const run = BASE && EMAIL && PASSWORD ? describe : describe.skip;

async function login(email: string, password: string) {
  const res = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
  const cookie = res.headers.get("set-cookie")?.split(";")[0] ?? "";
  return { res, cookie };
}

run("API (live server)", () => {
  it("health endpoint reports the database", async () => {
    const r = await fetch(`${BASE}/api/health`);
    expect(r.status).toBe(200);
    expect((await r.json()).database).toBe("up");
  });

  it("rejects unauthenticated API access", async () => {
    expect((await fetch(`${BASE}/api/devices`)).status).toBe(401);
  });

  it("rejects bad credentials with a generic message", async () => {
    const { res } = await login(EMAIL!, "definitely-wrong");
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("Invalid email or password.");
  });

  it("blocks cross-origin state changes", async () => {
    const r = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://attacker.example" },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
    });
    expect(r.status).toBe(403);
  });

  it("signs in, lists devices and validates query parameters", async () => {
    const { res, cookie } = await login(EMAIL!, PASSWORD!);
    expect(res.status).toBe(200);
    expect(cookie).toMatch(/^sentinel_session=/);
    const ok = await fetch(`${BASE}/api/devices`, { headers: { cookie } });
    expect(ok.status).toBe(200);
    expect(Array.isArray((await ok.json()).rows)).toBe(true);
    const bad = await fetch(`${BASE}/api/devices?sort=nope`, { headers: { cookie } });
    expect(bad.status).toBe(422);
  });

  it("logs out and invalidates the session", async () => {
    const { cookie } = await login(EMAIL!, PASSWORD!);
    await fetch(`${BASE}/api/auth/logout`, { method: "POST", headers: { cookie } });
    expect((await fetch(`${BASE}/api/devices`, { headers: { cookie } })).status).toBe(401);
  });
});

// End-to-end test of compulsory two-step sign-in against a running SentinelOS console.
// Uses a throwaway administrator with two-step on to switch the requirement, and always switches
// it off again at the end, so the main test administrator (password only) is never locked out.
// Usage: EMAIL=<admin> PASSWORD=<pw> node tests/e2e/require-two-step-e2e.mjs
import crypto from "node:crypto";

const CONSOLE = process.env.CONSOLE ?? "http://127.0.0.1:47310";
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
function client() {
  let cookie = "";
  return {
    async req(method, path, body, extra = {}) {
      const r = await fetch(CONSOLE + path, { method, headers: { "content-type": "application/json", cookie, origin: CONSOLE, ...extra }, body: body ? JSON.stringify(body) : undefined, redirect: "manual" });
      const sc = r.headers.get("set-cookie");
      if (sc && sc.startsWith("sentinel_session=")) cookie = sc.split(";")[0];
      const text = await r.text();
      let json = null;
      try { json = JSON.parse(text); } catch {}
      return { status: r.status, json, text };
    },
  };
}
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32decode(s) {
  let bits = 0, value = 0; const out = [];
  for (const ch of s.replace(/[^A-Z2-7]/g, "")) { value = (value << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function code(secret, offset = 0) {
  const step = Math.floor(Date.now() / 30000) + offset;
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac("sha1", b32decode(secret)).update(c).digest();
  const o = h[h.length - 1] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, "0");
}
async function setUpTwoStep(c) {
  const left = 30 - ((Date.now() / 1000) % 30);
  if (left < 12) await new Promise((res) => setTimeout(res, left * 1000 + 300));
  const secret = (await c.req("POST", "/api/account/two-step", { action: "start" })).json?.secret;
  const ok = (await c.req("POST", "/api/account/two-step", { action: "confirm", code: code(secret) })).status === 200;
  return ok ? secret : null;
}

async function main() {
  const main = client();
  check("main administrator signs in", (await main.req("POST", "/api/auth/login", { email: process.env.EMAIL, password: process.env.PASSWORD })).status === 200);
  const tag = crypto.randomBytes(3).toString("hex");
  const pw = "Correct-Horse-2026!";
  const adminEmail = `req2fa-admin-${tag}@e2e.test`, techEmail = `req2fa-tech-${tag}@e2e.test`;
  const a = await main.req("POST", "/api/users", { name: "Second Admin", email: adminEmail, role: "ADMIN", password: pw });
  const t = await main.req("POST", "/api/users", { name: "New Tech", email: techEmail, role: "TECHNICIAN", password: pw });
  const ids = [a.json?.user?.id ?? a.json?.id, t.json?.user?.id ?? t.json?.id];
  check("create a second administrator and a technician", a.status === 201 && t.status === 201);
  const tok = (await main.req("POST", "/api/tokens", { name: `req2fa ${tag}`, expiresInDays: 30 })).json;
  const token = tok?.token;

  check("an administrator without two-step can't make it compulsory", (await main.req("PUT", "/api/settings/security", { requireTwoStep: true })).status === 409);
  const admin2 = client();
  await admin2.req("POST", "/api/auth/login", { email: adminEmail, password: pw });
  const secret = await setUpTwoStep(admin2);
  check("the second administrator sets up two-step", !!secret);
  try {
    check("with two-step on, they can make it compulsory", (await admin2.req("PUT", "/api/settings/security", { requireTwoStep: true })).status === 200);

    const tech = client();
    check("a technician without two-step can still sign in with a password", (await tech.req("POST", "/api/auth/login", { email: techEmail, password: pw })).json?.ok === true);
    const home = await tech.req("GET", "/");
    check("but every console page sends them to set it up first", home.status === 307 && !home.text.includes("Needs attention"), `HTTP ${home.status}`);
    const dev = await tech.req("GET", "/devices");
    check("with nothing from the console in the reply", dev.status === 307 && !/hostname|Devices<\/h1>/.test(dev.text));
    check("the setup page shows the steps", (await tech.req("GET", "/two-step-setup")).text.includes("Set up two-step sign-in"));
    const api = await tech.req("GET", "/api/devices");
    check("and the API refuses them", api.status === 403 && /two-step/i.test(api.json?.error ?? ""), `HTTP ${api.status}`);
    check("the main administrator (no two-step) is held at setup too", (await main.req("GET", "/api/devices")).status === 403);
    check("API tokens of people without two-step stop working", (await client().req("GET", "/api/v1/devices", undefined, { authorization: `Bearer ${token}` })).status === 403);
    const techSecret = await setUpTwoStep(tech);
    check("the technician can set it up from that screen", !!techSecret);
    check("then the console opens for them", (await tech.req("GET", "/api/devices")).status === 200 && (await tech.req("GET", "/")).status === 200);
    check("they can't turn it off while it's compulsory", (await tech.req("POST", "/api/account/two-step", { action: "disable", password: pw })).status === 409);
    check("the change is in the audit log", (await admin2.req("GET", "/audit")).text.includes("Made two-step sign-in compulsory"));
  } finally {
    const off = await admin2.req("PUT", "/api/settings/security", { requireTwoStep: false });
    check("make it optional again", off.status === 200);
    check("the main administrator is back in", (await main.req("GET", "/api/devices")).status === 200);
    for (const id of ids) if (id) await main.req("PATCH", `/api/users/${id}`, { isActive: false });
    if (tok?.id) await main.req("DELETE", `/api/tokens/${tok.id}`);
  }
  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

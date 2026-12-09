// End-to-end test of two-step sign-in against a running SentinelOS console.
// Creates a throwaway technician, so the administrator account is never at risk of lockout.
// Usage: CONSOLE=http://127.0.0.1:47310 EMAIL=<admin> PASSWORD=<admin password> node tests/e2e/two-step-e2e.mjs
import crypto from "node:crypto";

const CONSOLE = process.env.CONSOLE ?? "http://127.0.0.1:47310";
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

/** A small client with its own session cookie. */
function client() {
  let cookie = "";
  return {
    get cookie() { return cookie; },
    async req(method, path, body) {
      const r = await fetch(CONSOLE + path, { method, headers: { "content-type": "application/json", cookie }, body: body ? JSON.stringify(body) : undefined, redirect: "manual" });
      const sc = r.headers.get("set-cookie");
      if (sc && sc.startsWith("sentinel_session=")) cookie = sc.split(";")[0];
      const text = await r.text();
      let json = null;
      try { json = JSON.parse(text); } catch {}
      return { status: r.status, json, text, setCookie: sc };
    },
  };
}

// Independent TOTP implementation (RFC 6238) so the test doesn't trust the app's own code.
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

async function main() {
  const admin = client();
  check("administrator signs in", (await admin.req("POST", "/api/auth/login", { email: process.env.EMAIL, password: process.env.PASSWORD })).status === 200);
  const email = `twostep-${crypto.randomBytes(3).toString("hex")}@e2e.test`;
  const password = "Correct-Horse-2026!";
  const created = await admin.req("POST", "/api/users", { name: "Two Step Tester", email, role: "TECHNICIAN", password });
  check("create a test technician", created.status === 201, `HTTP ${created.status} ${created.text.slice(0, 100)}`);
  const userId = created.json?.user?.id ?? created.json?.id;

  const u = client();
  check("sign in with just a password while two-step is off", (await u.req("POST", "/api/auth/login", { email, password })).json?.ok === true);
  check("status shows two-step off", (await u.req("GET", "/api/account/two-step")).json?.enabled === false);
  check("Settings shows the two-step section", (await u.req("GET", "/settings")).text.includes("Set up two-step sign-in"));

  // Start early in a 30-second window so the code doesn't roll over between the steps below.
  const left = 30 - ((Date.now() / 1000) % 30);
  if (left < 15) await new Promise((res) => setTimeout(res, left * 1000 + 300));
  const start = await u.req("POST", "/api/account/two-step", { action: "start" });
  const secret = start.json?.secret;
  check("setup returns a key and a QR code", /^[A-Z2-7]{32}$/.test(secret ?? "") && start.json?.qrSvg?.startsWith("<svg"));
  check("a wrong code doesn't turn it on", (await u.req("POST", "/api/account/two-step", { action: "confirm", code: "000000" })).status === 422);
  const conf = await u.req("POST", "/api/account/two-step", { action: "confirm", code: code(secret) });
  const recovery = conf.json?.recoveryCodes ?? [];
  check("a correct code turns it on and gives 10 recovery codes", conf.status === 200 && recovery.length === 10);
  check("status shows two-step on", (await u.req("GET", "/api/account/two-step")).json?.enabled === true);

  const s = client();
  const noCode = await s.req("POST", "/api/auth/login", { email, password });
  check("password alone now asks for a code and gives no session", noCode.json?.mfaRequired === true && !noCode.setCookie);
  check("a wrong code is refused", (await s.req("POST", "/api/auth/login", { email, password, code: "123456" })).status === 401);
  check("the code used during setup can't be used again", (await s.req("POST", "/api/auth/login", { email, password, code: code(secret) })).status === 401);
  const wrongPw = await s.req("POST", "/api/auth/login", { email, password: "Not-The-Password-1!", code: code(secret, 1) });
  check("a wrong password with a valid code gives the generic error", wrongPw.status === 401 && /Invalid email or password/.test(wrongPw.json?.error ?? "") && !wrongPw.json?.mfaRequired);
  const good = await s.req("POST", "/api/auth/login", { email, password, code: code(secret, 1) });
  check("password and the next code sign in", good.json?.ok === true && !!good.setCookie);
  check("the session works", (await s.req("GET", "/api/account/two-step")).status === 200);

  const r = client();
  const rc = await r.req("POST", "/api/auth/login", { email, password, recoveryCode: recovery[0].toUpperCase() });
  check("a recovery code signs in and reports 9 left", rc.json?.ok === true && rc.json?.recoveryCodesLeft === 9);
  check("a recovery code works only once", (await client().req("POST", "/api/auth/login", { email, password, recoveryCode: recovery[0] })).status === 401);

  check("turning off needs the right password", (await s.req("POST", "/api/account/two-step", { action: "disable", password: "wrong" })).status === 400);
  const regen = await s.req("POST", "/api/account/two-step", { action: "new-recovery-codes", password });
  check("new recovery codes replace the old ones", regen.json?.recoveryCodes?.length === 10 && (await s.req("GET", "/api/account/two-step")).json?.recoveryCodesLeft === 10);

  const usersPage = await admin.req("GET", "/settings");
  check("administrator sees two-step status and a reset button", usersPage.text.includes("Reset two-step"));
  check("a technician can't reset someone's two-step", (await s.req("DELETE", `/api/users/${userId}/two-step`)).status === 403);
  check("administrator resets two-step for a user who lost their phone", (await admin.req("DELETE", `/api/users/${userId}/two-step`)).status === 200);
  check("the reset signs that user out", (await s.req("GET", "/api/account/two-step")).status === 401);
  check("after a reset, the password alone works again", (await client().req("POST", "/api/auth/login", { email, password })).json?.ok === true);
  const audit = (await admin.req("GET", "/audit?q=twostep")).text + (await admin.req("GET", "/audit")).text;
  check("audit log records setup and reset", audit.includes("account.twostep.enable") && audit.includes("user.twostep.reset"));

  await admin.req("PATCH", `/api/users/${userId}`, { isActive: false });
  const passed = results.filter((x) => x.ok).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });

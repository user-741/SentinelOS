// End-to-end test of agent protection against the running desktop app, acting as a Windows agent:
// the lock setting and removal-code hash at check-in, tamper reports and alerts, the install-command
// check used before a reinstall, and removal on the PC with the code.
// Usage: EMAIL=<admin> PASSWORD=<pw> node tests/e2e/protection-e2e.mjs
import https from "node:https";
import crypto from "node:crypto";

const CONSOLE = process.env.CONSOLE ?? "http://127.0.0.1:47310";
const GATEWAY = process.env.GATEWAY ?? "https://127.0.0.1:47320";
const results = [];
let cookie = "";
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
async function req(method, path, body) {
  const r = await fetch(CONSOLE + path, { method, headers: { "content-type": "application/json", cookie, origin: CONSOLE }, body: body ? JSON.stringify(body) : undefined, redirect: "manual" });
  const sc = r.headers.get("set-cookie");
  if (sc && sc.startsWith("sentinel_session=")) cookie = sc.split(";")[0];
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}
function agent(method, path, body, credential) {
  return new Promise((resolve, reject) => {
    const u = new URL(GATEWAY + path);
    const data = body === undefined ? undefined : JSON.stringify(body);
    const r = https.request({ host: u.hostname, port: u.port, path: u.pathname, method, agent: false, rejectUnauthorized: false, headers: { "content-type": "application/json", ...(credential ? { authorization: `Bearer ${credential}` } : {}), ...(data ? { "content-length": Buffer.byteLength(data) } : {}) } }, (res) => {
      let buf = "";
      res.on("data", (c) => (buf += c));
      res.on("end", () => { let json = null; try { json = JSON.parse(buf); } catch {} resolve({ status: res.statusCode, json, text: buf }); });
    });
    r.on("error", reject);
    if (data) r.write(data);
    r.end();
  });
}

const host = "LOCK-PC-" + Math.floor(Math.random() * 9000 + 1000);
const facts = (extra = {}) => ({ hostname: host, osName: "Windows 11 Home", osVersion: "24H2", osBuild: "26100.2605", cpuCores: 4, totalRamBytes: 8589934592, uptimeSec: 3600, platform: "windows", ...extra });
const metrics = { cpuPercent: 5, memoryPercent: 40, diskPercent: 42, processCount: 120 };
const token = async () => /-Token '(set_[^']+)'/.exec((await req("POST", "/api/enrollment-tokens", { maxUses: 1 })).json.command)[1];

async function main() {
  check("administrator signs in", (await req("POST", "/api/auth/login", { email: process.env.EMAIL, password: process.env.PASSWORD })).status === 200);
  check("protection is on by default", (await req("PUT", "/api/settings/agent-protection", { enabled: true })).status === 200);

  const t1 = await token();
  check("a valid install command passes the reinstall check", (await agent("POST", "/api/agent/enroll-check", { token: t1 })).json?.valid === true);
  check("a made-up install command fails it", (await agent("POST", "/api/agent/enroll-check", { token: "set_not_a_real_token_1234567890" })).json?.valid === false);
  const enr = await agent("POST", "/api/agent/enroll", { token: t1, agentId: crypto.randomUUID(), agentVersion: "0.7.0", facts: facts() });
  const cred = enr.json?.credential;
  check("a Windows PC enrols", enr.status === 201 && !!cred);
  check("checking an install command doesn't use it up", (await agent("POST", "/api/agent/enroll-check", { token: t1 })).json?.valid === false);

  const ci = await agent("POST", "/api/agent/checkin", { agentVersion: "0.7.0", facts: facts(), metrics }, cred);
  const p = ci.json?.protection;
  check("the check-in tells the agent to lock itself", p?.enabled === true && typeof p.hash === "string" && p.hash.length === 64 && p.iterations >= 100000, JSON.stringify(p));
  const dev = (await req("GET", `/api/devices?q=${host}`)).json.rows[0];
  const code = (await req("GET", `/api/devices/${dev.id}/removal-code`)).json?.code;
  check("an administrator can see the removal code", /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code ?? ""), code);
  const hash = crypto.pbkdf2Sync(code.replace(/-/g, ""), p.salt, p.iterations, 32, "sha1").toString("hex");
  check("the agent's hash matches the code", hash === p.hash);
  const again = (await agent("POST", "/api/agent/checkin", { agentVersion: "0.7.0", facts: facts(), metrics }, cred)).json?.protection;
  check("the code stays the same between check-ins", again?.hash === p.hash);
  const audit = (await req("GET", "/audit")).text;
  check("viewing the code is in the audit log", audit.includes("Viewed the removal code"));

  // The PC reports it is locked, then reports tampering.
  await agent("POST", "/api/agent/checkin", { agentVersion: "0.7.0", facts: facts(), metrics, agentHealth: { protection: { on: true } } }, cred);
  check("the PC's Security tab shows protection is on", (await req("GET", `/devices/${dev.id}?tab=security`)).text.includes("can&#x27;t stop, change or remove the agent"));
  const tam = await agent("POST", "/api/agent/checkin", { agentVersion: "0.7.0", facts: facts(), metrics, agentHealth: { protection: { on: true }, tamper: [{ at: new Date().toISOString(), what: "The task 'SentinelOS Agent' was deleted. It has been put back." }] } }, cred);
  check("a tamper report is accepted", tam.status === 200, tam.text.slice(0, 120));
  const alerts = (await req("GET", `/api/alerts?deviceId=${dev.id}`)).text + (await req("GET", `/devices/${dev.id}?tab=alerts`)).text;
  check("it raises an alert", alerts.includes(`Someone tried to stop or remove SentinelOS on ${host}`));
  await agent("POST", "/api/agent/checkin", { agentVersion: "0.7.0", facts: facts(), metrics, agentHealth: { protection: { on: true } } }, cred);
  const still = (await req("GET", `/devices/${dev.id}?tab=alerts`)).text;
  check("the alert stays open after a clean check-in", still.includes(`Someone tried to stop or remove SentinelOS on ${host}`));
  check("the attempt is in the PC's activity", (await req("GET", `/devices/${dev.id}?tab=activity`)).text.includes("Someone tried to stop or remove the agent"));

  // Turning it off tells agents to unlock.
  await req("PUT", "/api/settings/agent-protection", { enabled: false });
  check("turning protection off tells the agent to unlock", (await agent("POST", "/api/agent/checkin", { agentVersion: "0.7.0", facts: facts(), metrics }, cred)).json?.protection?.enabled === false);
  check("a bad setting value is refused", (await req("PUT", "/api/settings/agent-protection", { enabled: "yes" })).status === 422);
  await req("PUT", "/api/settings/agent-protection", { enabled: true });

  // Mac and Linux agents aren't told to lock.
  const t2 = await token();
  const lx = await agent("POST", "/api/agent/enroll", { token: t2, agentId: crypto.randomUUID(), agentVersion: "0.6.0", facts: { ...facts(), hostname: host + "-LX", osName: "Ubuntu 24.04", platform: "linux" } });
  const lci = await agent("POST", "/api/agent/checkin", { agentVersion: "0.6.0", facts: { ...facts(), hostname: host + "-LX", osName: "Ubuntu 24.04", platform: "linux" }, metrics }, lx.json?.credential);
  check("Linux agents aren't asked to lock", lci.status === 200 && lci.json?.protection === undefined);

  // Remote control with RustDesk: the PC runs the setup command and reports its ID and password.
  const sc = await req("POST", `/api/devices/${dev.id}/commands`, { templateKey: "setup-remote-control", parameters: {}, confirm: true });
  check("remote control can be set up on a Windows Home PC", sc.status === 201 || sc.status === 200, `HTTP ${sc.status} ${sc.text.slice(0, 120)}`);
  const handed = (await agent("POST", "/api/agent/jobs", {}, cred)).json?.jobs ?? [];
  const sjob = handed.find((j) => j.script?.includes("rustdesk-1.5.0-x86_64.exe"));
  check("the PC gets the signed RustDesk setup script", !!sjob && sjob.script.includes("8555777215510D83D2D61C9DC984E4FCC838BD7E79F9D18A42585431F5E8BB47") && sjob.script.includes("O=PURSLANE"));
  const pw = "AbCdEfGhJkMnPqRsTuVw";
  await agent("POST", `/api/agent/jobs/${sjob?.id}`, { status: "SUCCEEDED", exitCode: 0, stdout: `Remote control is ready. RustDesk ID: 123456789\nSENTINELOS_REMOTE_CONTROL {"id":"123456789","version":"1.5.0","password":"${pw}"}\n` }, cred);
  const history = (await req("GET", `/api/commands/${sjob?.id}`)).text;
  check("the password isn't kept in the command output", history.includes("RustDesk ID: 123456789") && !history.includes(pw));
  const rc = await req("GET", `/api/devices/${dev.id}/remote-control`);
  check("a technician can see the ID and password to connect", rc.json?.id === "123456789" && rc.json?.password === pw);
  check("viewing it is in the audit log", (await req("GET", "/audit")).text.includes("Opened remote control (RustDesk)"));
  check("the device page offers remote control", (await req("GET", `/devices/${dev.id}`)).text.includes("Remote access"));
  await req("POST", `/api/devices/${dev.id}/commands`, { templateKey: "remove-remote-control", parameters: {}, confirm: true });
  const rjob = ((await agent("POST", "/api/agent/jobs", {}, cred)).json?.jobs ?? [])[0];
  await agent("POST", `/api/agent/jobs/${rjob?.id}`, { status: "SUCCEEDED", exitCode: 0, stdout: "Remote control removed.\nSENTINELOS_REMOTE_CONTROL_REMOVED\n" }, cred);
  check("removing it forgets the ID and password", (await req("GET", `/api/devices/${dev.id}/remote-control`)).status === 404);

  // Removed on the PC with the code.
  const bye = await agent("POST", "/api/agent/goodbye", { by: "CAMERON\\latif" }, cred);
  check("the agent says goodbye before removing itself", bye.status === 200, bye.text.slice(0, 100));
  const after = (await req("GET", `/devices/${dev.id}?tab=security`)).text;
  check("the PC shows it was removed with the code", after.includes("using the removal code") && after.includes("CAMERON\\latif"));
  check("and it's put in maintenance mode", (await req("GET", `/api/devices?q=${host}`)).json.rows.find((r) => r.id === dev.id)?.status === "MAINTENANCE");

  for (const h of [host, host + "-LX"]) {
    const d = (await req("GET", `/api/devices?q=${h}`)).json.rows.find((r) => r.hostname === h);
    if (d) await req("DELETE", `/api/devices/${d.id}`, { confirmHostname: h });
  }
  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

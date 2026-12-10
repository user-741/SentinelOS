// End-to-end test of the 0.5 features against a running SentinelOS desktop app: agent health and
// self-repair reports, the Security Centre (Defender threats, protection off, remote access tools),
// Troubleshoot fixes, Active Directory account checks, Employee 360, alert automations that open
// tickets, the read-only API with tokens, and the DNS-rebinding host check. Acts as the agent.
// Usage: EMAIL=<admin> PASSWORD=<pw> node tests/e2e/v5-e2e.mjs
import https from "node:https";
import http from "node:http";
import crypto from "node:crypto";

const CONSOLE = process.env.CONSOLE ?? "http://127.0.0.1:47310";
const GATEWAY = process.env.GATEWAY ?? "https://127.0.0.1:47320";
const results = [];
let cookie = "";
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 80_000, every = 2000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(every);
  }
}

async function consoleReq(method, path, body) {
  const r = await fetch(CONSOLE + path, { method, headers: { "content-type": "application/json", cookie }, body: body ? JSON.stringify(body) : undefined, redirect: "manual" });
  const sc = r.headers.get("set-cookie");
  if (sc && sc.startsWith("sentinel_session=")) cookie = sc.split(";")[0];
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}

function gatewayReq(method, path, { body, credential, fingerprint } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(GATEWAY + path);
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = https.request(
      { host: u.hostname, port: u.port, path: u.pathname, method, agent: false, rejectUnauthorized: false, headers: { "content-type": "application/json", ...(credential ? { authorization: `Bearer ${credential}` } : {}), ...(data ? { "content-length": Buffer.byteLength(data) } : {}) } },
      (res) => {
        const fp = crypto.createHash("sha256").update(res.socket.getPeerCertificate(true).raw).digest("hex").toUpperCase();
        if (fingerprint && fp !== fingerprint) { res.destroy(); return reject(new Error("PIN_MISMATCH")); }
        let buf = "";
        res.on("data", (c) => (buf += c));
        res.on("end", () => { let json = null; try { json = JSON.parse(buf); } catch {} resolve({ status: res.statusCode, json, text: buf }); });
      }
    );
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}


const facts = (host) => ({ hostname: host, osName: "Windows 11 Pro", osVersion: "24H2", osBuild: "26100.2605", manufacturer: "Dell Inc.", model: "Latitude 7440", serialNumber: "V" + host, cpuModel: "Intel Core i7", cpuCores: 8, totalRamBytes: 17179869184, totalDiskBytes: 512110190592, freeDiskBytes: 256055095296, ipAddress: "192.168.1.60", macAddress: "00-15-5D-01-02-09", uptimeSec: 3600 });
const metrics = { cpuPercent: 10, memoryPercent: 40, diskPercent: 50, processCount: 120 };
const goodPosture = { defender: { antivirusEnabled: true, realTimeProtection: true, signatureAgeDays: 0 }, firewall: { domain: true, private: true, public: true }, bitlocker: { protection: "On" }, updates: { rebootRequired: false }, threats: [], localAdmins: [{ name: "PC\\Administrator", kind: "User" }], directory: { joined: true, domain: "corp.example", adTools: true } };

function rawGet(path, host) {
  return new Promise((resolve) => {
    const u = new URL(CONSOLE + path);
    http.get({ host: u.hostname, port: u.port, path: u.pathname, headers: { host } }, (res) => { res.resume(); resolve(res.statusCode); }).on("error", () => resolve(0));
  });
}
async function apiGet(path, token) {
  const r = await fetch(CONSOLE + path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  let json = null;
  try { json = await r.json(); } catch {}
  return { status: r.status, json };
}

async function main() {
  check("administrator signs in", (await consoleReq("POST", "/api/auth/login", { email: process.env.EMAIL, password: process.env.PASSWORD })).status === 200);
  const tok = await consoleReq("POST", "/api/enrollment-tokens", { maxUses: 1 });
  const token = /-Token '(set_[^']+)'/.exec(tok.json.command)[1];
  const fingerprint = /\$fp='([A-F0-9]{64})'/.exec(tok.json.command)[1];
  const host = "V5-PC-" + Math.floor(Math.random() * 9000 + 1000);
  const cred = (await gatewayReq("POST", "/api/agent/enroll", { body: { token, agentId: crypto.randomUUID(), agentVersion: "0.5.0", facts: facts(host) }, fingerprint })).json.credential;
  const checkin = (body) => gatewayReq("POST", "/api/agent/checkin", { body: { agentVersion: "0.5.0", facts: facts(host), metrics, ...body }, credential: cred, fingerprint });
  const r0 = await checkin({ posture: goodPosture, inventory: { applications: [{ name: "Google Chrome", version: "131" }] }, agentHealth: { errors24h: 0, watchdogTask: true, lastRunMs: 4000, repairs: [] } });
  check("a 0.5 agent checks in with its health report", r0.status === 200, `HTTP ${r0.status} ${r0.text.slice(0, 160)}`);
  const devs = (await consoleReq("GET", `/api/devices?q=${host}`)).json;
  const dev = (devs.rows ?? devs.devices ?? []).find((d) => d.hostname === host);
  const alerts = async () => (await consoleReq("GET", `/api/alerts?deviceId=${dev.id}&status=active&limit=50`)).json.alerts;
  check("a healthy PC has no security or agent alerts", (await alerts()).length === 0);

  // An automation that opens a ticket when Defender finds something (set up before the detection).
  const flow = await consoleReq("POST", "/api/automation", { name: "E2E scan after a threat", trigger: "ALERT", alertType: "DEFENDER_THREAT", cooldownMinutes: 60, targetKind: "DEVICES", targetDeviceIds: [dev.id], templateKey: "defender-quick-scan", parameters: {}, createTicket: true });
  check("create an alert automation that also opens a ticket", flow.status === 201, `HTTP ${flow.status} ${flow.text.slice(0, 160)}`);

  /* ---------- Security Centre ---------- */
  const bad = {
    ...goodPosture,
    defender: { antivirusEnabled: true, realTimeProtection: false, signatureAgeDays: 0 },
    threats: [{ id: "2147735503", name: "Trojan:Win32/Wacatac.B!ml", detectedAt: new Date().toISOString(), status: 1, resources: ["file:_C:\\Users\\jdoe\\Downloads\\invoice.exe"] }, { id: "1", name: "PUA:Win32/Old", detectedAt: new Date().toISOString(), status: 3 }],
    localAdmins: [{ name: "PC\\Administrator", kind: "User" }, { name: "CORP\\jdoe", kind: "User" }],
  };
  await checkin({ posture: bad, inventory: { applications: [{ name: "Google Chrome", version: "131" }, { name: "AnyDesk", version: "9.0" }] }, agentHealth: { errors24h: 14, lastError: "Check-in timed out", watchdogTask: true, lastRunMs: 5000, repairs: [{ at: new Date().toISOString(), what: "The main task was turned off, so the watchdog turned it back on" }] } });
  const types = (await alerts()).map((a) => a.type).sort();
  check("Defender finding something that's still there raises an alert", types.includes("DEFENDER_THREAT"), types.join(","));
  check("real-time protection being off raises an alert", types.includes("SECURITY_OFF"));
  check("an unapproved remote access tool raises an alert", types.includes("REMOTE_TOOL"));
  check("an unhealthy agent raises an alert", types.includes("AGENT_PROBLEM"));
  const threat = (await alerts()).find((a) => a.type === "DEFENDER_THREAT");
  check("the threat alert names the threat, not the quarantined one", threat?.description.includes("Wacatac") && !threat.description.includes("PUA:Win32/Old"), threat?.description.slice(0, 120));
  const sec = await consoleReq("GET", "/security");
  check("the Security page shows the PC, threat and tool", sec.status === 200 && sec.text.includes(host) && sec.text.includes("Wacatac") && sec.text.includes("AnyDesk"));
  check("approving a remote tool needs an administrator's same-origin request", (await fetch(CONSOLE + "/api/security/approved-tools", { method: "PUT", headers: { "content-type": "application/json", cookie, origin: "https://evil.example" }, body: '{"tools":["anydesk"]}' })).status === 403);
  check("approve AnyDesk", (await consoleReq("PUT", "/api/security/approved-tools", { tools: ["anydesk"] })).status === 200);
  check("approving it clears the alert", !(await alerts()).some((a) => a.type === "REMOTE_TOOL"));
  const scanAll = await consoleReq("POST", "/api/security/actions", { action: "quick-scan", deviceIds: [dev.id] });
  check("a Defender scan from the Security page asks for confirmation", scanAll.status === 428, `HTTP ${scanAll.status}`);
  const scan = await consoleReq("POST", "/api/security/actions", { action: "quick-scan", deviceIds: [dev.id], confirm: true });
  check("start a Defender quick scan", scan.status === 200 && scan.json.queued >= 1, scan.text.slice(0, 120));

  /* ---------- Agent health and recovery ---------- */
  const page = (await consoleReq("GET", `/devices/${dev.id}`)).text;
  check("the device page shows agent health and the watchdog repair", page.includes("Agent health") && page.includes("watchdog turned it back on"));
  check("the Security tab lists the unexpected administrator", (await consoleReq("GET", `/devices/${dev.id}?tab=security`)).text.includes("CORP\\jdoe"));

  /* ---------- Alert automation opened a ticket ---------- */
  const ticketed = await until(async () => (await alerts()).find((a) => a.type === "DEFENDER_THREAT" && a.ticketId), 75_000);
  check("the automation opened a ticket for the threat alert", !!ticketed);

  /* ---------- Troubleshoot ---------- */
  const fix = await consoleReq("POST", `/api/devices/${dev.id}/commands`, { templateKey: "fix-dns", parameters: {}, confirm: true });
  check("queue a DNS fix", fix.status === 201 || fix.status === 200, `HTTP ${fix.status} ${fix.text.slice(0, 120)}`);
  const jobs = (await gatewayReq("POST", "/api/agent/jobs", { body: {}, credential: cred, fingerprint })).json.jobs;
  const fixJob = jobs.find((j) => j.name && /DNS/i.test(j.name));
  check("the PC receives the fix with its approved script", !!fixJob && typeof fixJob.script === "string" && fixJob.script.includes("Out-Result"), jobs.map((j) => j.name).join(", "));
  for (const j of jobs.filter((x) => x !== fixJob)) await gatewayReq("POST", `/api/agent/jobs/${j.id}`, { body: { status: "SUCCEEDED", exitCode: 0, stdout: '{"result":"done","summary":"Scan started","checks":[]}' }, credential: cred, fingerprint });
  if (fixJob) await gatewayReq("POST", `/api/agent/jobs/${fixJob.id}`, { body: { status: "SUCCEEDED", exitCode: 0, stdout: '{"result":"fixed","summary":"Names resolve again after clearing the DNS cache.","checks":[{"name":"Can look up microsoft.com","before":false,"after":true,"ok":true}]}' }, credential: cred, fingerprint });
  const ts = (await consoleReq("GET", `/devices/${dev.id}?tab=troubleshoot`)).text;
  check("Troubleshoot shows the fix's before and after", ts.includes("Names resolve again") && ts.includes("Can look up microsoft.com"));

  /* ---------- Directory ---------- */
  check("Directory lists the PC with the AD tools", (await consoleReq("GET", "/directory")).text.includes(host));
  check("a sign-in name with shell characters is refused", (await consoleReq("POST", `/api/devices/${dev.id}/commands`, { templateKey: "ad-check-account", parameters: { Username: "jdoe;whoami" } })).status === 422);
  const chk = await consoleReq("POST", `/api/devices/${dev.id}/commands`, { templateKey: "ad-check-account", parameters: { Username: "jdoe" } });
  check("check jdoe's account", chk.status === 201 || chk.status === 200, `HTTP ${chk.status}`);
  const jobs2 = (await gatewayReq("POST", "/api/agent/jobs", { body: {}, credential: cred, fingerprint })).json.jobs;
  const adJob = jobs2.find((j) => j.parameters?.Username === "jdoe") ?? jobs2[0];
  check("the account check never handles a password", !!adJob && !/Set-ADAccountPassword|-NewPassword|ConvertTo-SecureString/i.test(adJob.script ?? ""));
  if (adJob) await gatewayReq("POST", `/api/agent/jobs/${adJob.id}`, { body: { status: "SUCCEEDED", exitCode: 0, stdout: JSON.stringify({ found: true, username: "jdoe", displayName: "Jane Doe", enabled: true, lockedOut: true, lockoutTime: new Date().toISOString(), lockoutSource: "JANE-PHONE", badLogonCount: 5, groups: "Staff" }) }, credential: cred, fingerprint });
  const dir = (await consoleReq("GET", "/directory")).text;
  check("Directory explains why Jane can't sign in", dir.includes("Jane Doe can&#x27;t sign in") || dir.includes("Jane Doe can't sign in"));
  check("and where the wrong passwords came from", dir.includes("JANE-PHONE"));

  /* ---------- Employee 360 ---------- */
  const emp = await consoleReq("POST", "/api/employees", { name: "Jane Doe V5", email: `jane.${Date.now()}@example.com`, department: "Sales", jobTitle: "Account Manager", adUsername: "jdoe" });
  check("add an employee with a Windows sign-in name", emp.status === 201, emp.text.slice(0, 120));
  check("a sign-in name with spaces is refused", (await consoleReq("POST", "/api/employees", { name: "X", email: `x.${Date.now()}@example.com`, department: "S", jobTitle: "T", adUsername: "bad name" })).status === 422);
  const empId = emp.json?.employee?.id;
  await consoleReq("PATCH", `/api/devices/${dev.id}`, { ownerId: empId });
  const t = await consoleReq("POST", "/api/tickets", { title: "V5 Jane can't print", description: "Printer says offline.", priority: "MEDIUM", requesterId: empId });
  check("a ticket can say who it's for", t.status === 201 && (t.json.ticket?.requesterId ?? empId) === empId, t.text.slice(0, 120));
  const e360 = await consoleReq("GET", `/employees/${empId}`);
  check("the employee page brings their PC, tickets, alerts and account together", e360.status === 200 && e360.text.includes(host) && e360.text.includes("V5 Jane can") && e360.text.includes("Wacatac") && e360.text.includes("jdoe"));
  check("an unknown employee shows Not found", (await consoleReq("GET", "/employees/doesnotexist000000")).text.includes("404"));

  /* ---------- API ---------- */
  const mk = await consoleReq("POST", "/api/tokens", { name: "E2E report", expiresInDays: 30 });
  const apiToken = mk.json?.token;
  check("create an API token (shown once)", mk.status === 201 && /^sos_[A-Za-z0-9_-]{8}_/.test(apiToken ?? ""));
  check("the token list never includes the token", !(await consoleReq("GET", "/api/tokens")).text.includes(apiToken));
  let list, mine, cursor = "";
  for (let i = 0; i < 20 && !mine; i++) {
    list = await apiGet(`/api/v1/devices?limit=1000${cursor ? `&cursor=${cursor}` : ""}`, apiToken);
    mine = list.json?.data?.find((d) => d.id === dev.id);
    cursor = list.json?.nextCursor;
    if (!cursor) break;
  }
  check("read devices with the token", list.status === 200 && !!mine && mine.employee?.id === empId && mine.security === "at_risk", JSON.stringify(mine ?? list.json).slice(0, 160));
  const one = await apiGet(`/api/v1/devices/${dev.id}`, apiToken);
  check("read one device with its agent health and alerts", one.status === 200 && one.json.data.agentHealth?.errors24h === 14 && one.json.data.openAlerts.length > 0);
  const pg = await apiGet("/api/v1/alerts?limit=1", apiToken);
  const pg2 = pg.json?.nextCursor ? await apiGet(`/api/v1/alerts?limit=1&cursor=${pg.json.nextCursor}`, apiToken) : null;
  check("lists are paged", pg.json?.data?.length === 1 && !!pg2 && pg2.json.data[0]?.id !== pg.json.data[0]?.id);
  let allOk = true;
  for (const r of ["alerts", "tickets", "changes", "updates", "software", "employees"]) {
    const x = await apiGet(`/api/v1/${r}?limit=5`, apiToken);
    if (x.status !== 200 || !Array.isArray(x.json?.data)) { allOk = false; console.log(`   ${r}: HTTP ${x.status} ${JSON.stringify(x.json).slice(0, 160)}`); }
  }
  check("every API resource answers", allOk);
  check("a bad filter is explained", (await apiGet("/api/v1/changes?since=yesterday", apiToken)).status === 422);
  check("no token means 401", (await apiGet("/api/v1/devices")).status === 401);
  check("a made-up token is refused", (await apiGet("/api/v1/devices", "sos_abcdefgh_" + "x".repeat(32))).status === 401);
  check("unknown resources are a 404", (await apiGet("/api/v1/passwords", apiToken)).status === 404);
  check("the API can't change anything", (await fetch(CONSOLE + "/api/v1/devices", { method: "POST", headers: { authorization: `Bearer ${apiToken}` } })).status === 405);
  check("the gateway doesn't expose the API", (await gatewayReq("GET", "/api/v1/devices", { credential: apiToken, fingerprint })).status === 404);
  check("revoke the token", (await consoleReq("DELETE", `/api/tokens/${mk.json.id}`)).status === 200);
  check("a revoked token stops working", (await apiGet("/api/v1/devices", apiToken)).status === 401);

  /* ---------- DNS rebinding ---------- */
  check("the console refuses requests addressed to another host name", (await rawGet("/login", "evil.example:47310")) === 421);
  check("but answers requests to this computer", (await rawGet("/login", "127.0.0.1:47310")) === 200);

  /* ---------- Pages ---------- */
  for (const p of ["/security", "/directory", "/help", "/help/api", "/settings", "/automation", "/employees"]) check(`${p} loads`, (await consoleReq("GET", p)).status === 200);

  if (!process.env.KEEP_DATA) {
    await consoleReq("DELETE", `/api/devices/${dev.id}`, { confirmHostname: host });
    if (flow.json?.workflow) await consoleReq("DELETE", `/api/automation/${flow.json.workflow.id}`);
    await consoleReq("PUT", "/api/security/approved-tools", { tools: [] });
  } else console.log(`Kept ${host} (${dev.id}) and employee ${empId}`);
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });

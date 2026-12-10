// End-to-end test of the 0.6 Windows features against the running desktop app, acting as a
// Windows agent: remote access over a VPN, isolation, protection actions and the report builder.
// Usage: EMAIL=<admin> PASSWORD=<pw> node tests/e2e/v6-e2e.mjs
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
  return { status: r.status, json, text, headers: r.headers };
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

const host = "V6-PC-" + Math.floor(Math.random() * 9000 + 1000);
const facts = (extra = {}) => ({ hostname: host, osName: "Windows 11 Pro", osVersion: "24H2", osBuild: "26100.2605", manufacturer: "Lenovo", model: "ThinkPad T14", serialNumber: "V6" + host, cpuModel: "AMD Ryzen 7", cpuCores: 8, totalRamBytes: 17179869184, totalDiskBytes: 512e9, freeDiskBytes: 300e9, ipAddress: "10.20.30.40", macAddress: "00-11-22-33-44-55", uptimeSec: 3600, platform: "windows", ...extra });
const metrics = { cpuPercent: 12, memoryPercent: 40, diskPercent: 42, processCount: 150 };
const posture = { defender: { antivirusEnabled: true, realTimeProtection: true, signatureAgeDays: 1 }, firewall: { domain: true, private: true, public: true }, bitlocker: { protection: "On" }, remoteDesktop: { enabled: true, nla: true, port: 3389 } };

async function finishJobs(cred, results) {
  const jobs = (await agent("POST", "/api/agent/jobs", {}, cred)).json?.jobs ?? [];
  for (const j of jobs) await agent("POST", `/api/agent/jobs/${j.id}`, { status: "SUCCEEDED", exitCode: 0, stdout: results(j) }, cred);
  return jobs;
}

async function main() {
  check("administrator signs in", (await req("POST", "/api/auth/login", { email: process.env.EMAIL, password: process.env.PASSWORD })).status === 200);
  const tok = (await req("POST", "/api/enrollment-tokens", { maxUses: 1 })).json;
  const token = /-Token '(set_[^']+)'/.exec(tok.command)[1];
  const enr = await agent("POST", "/api/agent/enroll", { token, agentId: crypto.randomUUID(), agentVersion: "0.6.0", facts: facts() });
  const cred = enr.json?.credential;
  check("a Windows PC enrols", enr.status === 201 && !!cred);

  // VPN remote access
  const ci = await agent("POST", "/api/agent/checkin", { agentVersion: "0.6.0", facts: facts({ addresses: [{ ip: "10.20.30.40", iface: "Wi-Fi" }, { ip: "100.101.102.103", iface: "Tailscale" }], vpnName: "v6-pc.tail1234.ts.net" }), metrics, posture }, cred);
  check("check-in with VPN addresses is accepted", ci.status === 200, ci.text.slice(0, 120));
  check("the reply lists the console's addresses", Array.isArray(ci.json?.servers) && ci.json.servers.length > 0);
  const dev = (await req("GET", `/api/devices?q=${host}`)).json.rows[0];
  const page = (await req("GET", `/devices/${dev.id}`)).text;
  check("Connect over offers the VPN name", page.includes("v6-pc.tail1234.ts.net") && page.includes("10.20.30.40"));
  const vpn = await req("POST", `/api/devices/${dev.id}/remote`, { reason: "Fix Outlook from home", address: "v6-pc.tail1234.ts.net" });
  check("Remote Desktop over the VPN name works", vpn.status === 200 && vpn.text.includes("full address:s:v6-pc.tail1234.ts.net"), `HTTP ${vpn.status}`);
  const typed = await req("POST", `/api/devices/${dev.id}/remote`, { reason: "test", address: "evil.example.com" });
  check("an address the PC didn't report is refused", typed.status === 422);

  // Isolation
  const iso = await req("POST", `/api/devices/${dev.id}/commands`, { templateKey: "isolate-device", parameters: { Hours: 2 }, confirm: true });
  check("an administrator can isolate a PC", iso.status === 201 || iso.status === 200, `HTTP ${iso.status} ${iso.text.slice(0, 100)}`);
  const ran = await finishJobs(cred, () => JSON.stringify({ result: "done", summary: "Isolated.", checks: [] }));
  check("the agent collects the isolation script", ran.some((j) => j.name === "Isolate this PC from the network"));
  const isoPage = (await req("GET", `/devices/${dev.id}`)).text;
  check("the PC shows as isolated", /isolated/i.test(isoPage) && isoPage.includes("Release"));
  await agent("POST", "/api/agent/checkin", { agentVersion: "0.6.0", facts: facts(), metrics, agentHealth: { isolatedSince: new Date().toISOString() } }, cred);
  check("the security page lists it", (await req("GET", "/security")).text.includes(host));
  const rep = await req("POST", "/api/reports/run", { config: { dataset: "devices", columns: ["hostname", "isolated"], filters: [{ field: "isolated", op: "true", value: "" }], groupBy: null, sort: null } });
  check("a report finds isolated PCs", rep.status === 200 && rep.json.rows.some((r) => r[0] === host), `HTTP ${rep.status}`);
  await req("POST", `/api/devices/${dev.id}/commands`, { templateKey: "release-isolation", confirm: true });
  await finishJobs(cred, () => JSON.stringify({ result: "done", summary: "Released.", checks: [] }));
  await agent("POST", "/api/agent/checkin", { agentVersion: "0.6.0", facts: facts(), metrics, agentHealth: { isolatedSince: null } }, cred);
  const rep2 = await req("POST", "/api/reports/run", { config: { dataset: "devices", columns: ["hostname"], filters: [{ field: "isolated", op: "true", value: "" }, { field: "hostname", op: "is", value: host }], groupBy: null, sort: null } });
  check("release clears isolation", rep2.json?.total === 0);

  // Protection actions
  const act = (action, parameters) => req("POST", "/api/security/actions", { action, parameters, deviceIds: [dev.id], confirm: true });
  check("safe DNS queues", (await act("safe-dns", { Level: "family" })).status === 200);
  check("blocking websites queues", (await act("block-sites", { Sites: "example.com,bad.test" })).status === 200);
  check("an unsafe site list is refused", (await act("block-sites", { Sites: "x.com; rm" })).status === 422);
  check("app blocking queues in audit mode", (await act("block-apps", { Apps: "tor.exe", Mode: "audit" })).status === 200);
  check("an unsafe app name is refused", (await act("block-apps", { Apps: "a.exe$(x)", Mode: "audit" })).status === 422);
  const got = await finishJobs(cred, () => JSON.stringify({ result: "done", summary: "Done.", checks: [] }));
  check("the agent gets the three protection scripts", got.length === 3, `${got.length}`);
  check("the security page shows the results", (await req("GET", "/security")).text.includes("Recent protection results"));

  // Reports
  const cfg = { dataset: "devices", columns: ["hostname", "os", "status"], filters: [{ field: "hostname", op: "contains", value: "V6-PC-" }], groupBy: null, sort: { field: "hostname", dir: "asc" } };
  const run = await req("POST", "/api/reports/run", { config: cfg });
  check("a device report runs", run.status === 200 && run.json.rows.some((r) => r[0] === host));
  check("bad report columns are refused", (await req("POST", "/api/reports/run", { config: { ...cfg, columns: ["password"] } })).status === 422);
  const grouped = await req("POST", "/api/reports/run", { config: { dataset: "alerts", columns: ["title", "severity"], filters: [], groupBy: "severity", sort: null } });
  check("a grouped report gives counts", grouped.status === 200 && Array.isArray(grouped.json.groups));
  const saved = await req("POST", "/api/reports", { name: `V6 test ${host}`, shared: false, config: cfg });
  check("save a report", saved.status === 201 || saved.status === 200, `HTTP ${saved.status}`);
  const rid = saved.json?.report?.id ?? saved.json?.id;
  const csv = await req("GET", `/api/reports/export?id=${rid}`);
  check("export it as CSV", csv.status === 200 && /text\/csv/.test(csv.headers.get("content-type") ?? "") && csv.text.includes(host));
  check("CSV cells can't start a formula", !/^[=+@-]/m.test(csv.text.split("\n").slice(1).join("\n")));
  check("the Reports page lists it", (await req("GET", "/reports")).text.includes(`V6 test ${host}`));
  check("delete the report", (await req("DELETE", `/api/reports/${rid}`)).status === 200);

  check("clean up the test PC", (await req("DELETE", `/api/devices/${dev.id}`, { confirmHostname: host })).status === 200);
  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

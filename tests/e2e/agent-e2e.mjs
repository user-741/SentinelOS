// End-to-end test of the agent pipeline against a running SentinelOS desktop app.
// Acts exactly like the PowerShell agent: HTTPS to the gateway with the pinned certificate,
// PowerShell-style JSON (single items instead of arrays, ISO dates).
// Usage: CONSOLE=http://127.0.0.1:47310 GATEWAY=https://127.0.0.1:47320 EMAIL=... PASSWORD=... node tests/e2e/agent-e2e.mjs
import https from "node:https";
import crypto from "node:crypto";
import fs from "node:fs";
// The Windows agent's current version, from the code, so this test never needs editing for a new agent.
const AGENT_VERSION = /AGENT_VERSION = "([^"]+)"/.exec(fs.readFileSync(new URL("../../src/lib/agent-version.ts", import.meta.url), "utf8"))[1];

const CONSOLE = process.env.CONSOLE ?? "http://127.0.0.1:47310";
const GATEWAY = process.env.GATEWAY ?? "https://127.0.0.1:47320";
const results = [];
let cookie = "";
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

async function consoleReq(method, path, body) {
  const r = await fetch(CONSOLE + path, { method, headers: { "content-type": "application/json", cookie }, body: body ? JSON.stringify(body) : undefined, redirect: "manual" });
  const sc = r.headers.get("set-cookie");
  if (sc && sc.startsWith("sentinel_session=")) cookie = sc.split(";")[0];
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}

function gatewayReq(method, path, { body, credential, fingerprint, raw } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(GATEWAY + path);
    const data = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
    const req = https.request(
      { host: u.hostname, port: u.port, path: u.pathname, method, agent: false, rejectUnauthorized: false, headers: { "content-type": "application/json", "user-agent": "SentinelOS-Agent/0.2.0", ...(credential ? { authorization: `Bearer ${credential}` } : {}), ...(data ? { "content-length": Buffer.byteLength(data) } : {}) } },
      (res) => {
        // Certificate pinning, as the agent does.
        const der = res.socket.getPeerCertificate(true).raw;
        const fp = crypto.createHash("sha256").update(der).digest("hex").toUpperCase();
        if (fingerprint && fp !== fingerprint) { res.destroy(); return reject(new Error("PIN_MISMATCH")); }
        let buf = "";
        res.on("data", (c) => (buf += c));
        res.on("end", () => { let json = null; try { json = JSON.parse(buf); } catch {} resolve({ status: res.statusCode, json, text: buf, fp }); });
      }
    );
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

const guid = () => crypto.randomUUID();
const facts = (host, disk = 50) => ({ hostname: host, osName: "Windows 11 Pro", osVersion: "24H2", osBuild: "26100.2605", manufacturer: "Dell Inc.", model: "Latitude 7440", serialNumber: "E2E" + host, cpuModel: "Intel(R) Core(TM) i7-1365U", cpuCores: 12, totalRamBytes: 17179869184, totalDiskBytes: 512110190592, freeDiskBytes: 512110190592 * (1 - disk / 100), ipAddress: "192.168.1.50", macAddress: "00-15-5D-01-02-03", uptimeSec: 3600 });

async function main() {
  const login = await consoleReq("POST", "/api/auth/login", { email: process.env.EMAIL, password: process.env.PASSWORD });
  check("technician console sign-in", login.status === 200);

  // 1. Enrollment code + command
  const tok = await consoleReq("POST", "/api/enrollment-tokens", { maxUses: 1 });
  check("create enrollment code", tok.status === 201, `HTTP ${tok.status}`);
  const token = /-Token '(set_[^']+)'/.exec(tok.json.command)?.[1];
  const fingerprint = /\$fp='([A-F0-9]{64})'/.exec(tok.json.command)?.[1];
  check("install command contains token and pinned fingerprint", !!token && !!fingerprint);

  // 2. Gateway: serves agent scripts, hides the console
  const script = await gatewayReq("GET", "/agent/install.ps1", { fingerprint });
  check("gateway serves install.ps1 over pinned HTTPS", script.status === 200 && script.text.includes("SentinelOS Agent installer"));
  check("gateway serves agent.ps1", (await gatewayReq("GET", "/agent/agent.ps1", { fingerprint })).text.includes(`$AgentVersion = '${AGENT_VERSION}'`));
  const sigs = await Promise.all(["agent.ps1.sig", "commands.json", "commands.json.sig"].map((f) => gatewayReq("GET", `/agent/${f}`, { fingerprint })));
  check("gateway serves the signatures and the signed list of approved scripts", sigs.every((r) => r.status === 200) && sigs[1].text.includes('"commands"'));
  check("gateway does not expose the console sign-in", (await gatewayReq("POST", "/api/auth/login", { body: {}, fingerprint })).status === 404);
  check("gateway does not expose console pages", (await gatewayReq("GET", "/", { fingerprint })).status === 404);
  let pinRejected = false;
  try { await gatewayReq("GET", "/agent/agent.ps1", { fingerprint: "0".repeat(64) }); } catch (e) { pinRejected = e.message === "PIN_MISMATCH"; }
  check("agent refuses a server with the wrong certificate", pinRejected);

  // 3. Enrol
  const agentId = guid();
  const host = "E2E-LT-" + Math.floor(Math.random() * 9000 + 1000);
  const enr = await gatewayReq("POST", "/api/agent/enroll", { body: { token, agentId, agentVersion: "0.2.0", facts: facts(host, 96) }, fingerprint });
  check("enrol with a valid code", enr.status === 201 && /^sdc_/.test(enr.json?.credential ?? ""), `HTTP ${enr.status}`);
  const cred = enr.json.credential;
  const reuse = await gatewayReq("POST", "/api/agent/enroll", { body: { token, agentId: guid(), agentVersion: "0.2.0", facts: facts("OTHER") }, fingerprint });
  check("a single-use code cannot be reused", reuse.status === 403 && /already been used/.test(reuse.json?.error ?? ""));
  const badTok = await gatewayReq("POST", "/api/agent/enroll", { body: { token: "set_" + "z".repeat(32), agentId: guid(), agentVersion: "0.2.0", facts: facts("X") }, fingerprint });
  check("an unknown code is refused", badTok.status === 403);
  const st = await consoleReq("GET", `/api/enrollment-tokens/${tok.json.id}`);
  check("Add device window sees the computer connect", st.json?.useCount === 1 && st.json?.device?.hostname === host);

  // 4. Check-in with PowerShell-shaped inventory and posture
  const body = {
    agentVersion: "0.2.0",
    facts: facts(host, 96),
    metrics: { cpuPercent: 23.4, memoryPercent: 61.2, memoryUsedBytes: 10e9, diskPercent: 96, diskFreeBytes: 20e9, netInBytesPerSec: 12000, netOutBytesPerSec: 3000, processCount: 212 },
    inventory: {
      applications: [{ name: "Google Chrome", version: "131.0.6778.140", publisher: "Google LLC", installDate: "20241101" }, { name: "7-Zip 24.08 (x64)", version: "24.08", publisher: "Igor Pavlov", installDate: "" }],
      services: [{ name: "WinDefend", displayName: "Microsoft Defender Antivirus Service", state: "Stopped", startType: "Automatic" }, { name: "Spooler", displayName: "Print Spooler", state: "Running", startType: "Automatic" }],
      processes: { pid: 4, name: "System", cpuPercent: 0.4, memoryBytes: 1000000 },
      networkInterfaces: { name: "Wi-Fi", macAddress: "00-15-5D-01-02-03", ipv4: "192.168.1.50", ipv6: ["fe80::1"], gateway: "192.168.1.1", dnsServers: "192.168.1.1", isUp: true, speedMbps: 866 },
      events: [{ occurredAt: new Date(Date.now() - 3600e3).toISOString(), source: "Security", eventId: 4625, level: "WARNING", message: "An account failed to sign in." }],
    },
    posture: { defender: { antivirusEnabled: true, realTimeProtection: true, signatureAgeDays: 1, quickScanAgeDays: 2 }, firewall: { domain: true, private: true, public: false }, bitlocker: { protection: "Off" }, updates: { lastInstalledAt: new Date(Date.now() - 10 * 86400e3).toISOString(), lastInstalledKb: "KB5048667", rebootRequired: false } },
  };
  const ci = await gatewayReq("POST", "/api/agent/checkin", { body, credential: cred, fingerprint });
  check("check-in accepted", ci.status === 200, `HTTP ${ci.status} ${ci.text.slice(0, 120)}`);
  check("check-in rejected without a credential", (await gatewayReq("POST", "/api/agent/checkin", { body, fingerprint })).status === 401);
  check("check-in rejected with a forged credential", (await gatewayReq("POST", "/api/agent/checkin", { body, credential: cred.replace(/.{6}$/, "AAAAAA"), fingerprint })).status === 401);

  const list = await consoleReq("GET", `/api/devices?q=${host}`);
  const dev = list.json?.rows?.[0];
  check("device appears in the inventory", dev?.hostname === host);
  check("disk at 96% shows as Critical", dev?.status === "CRITICAL", dev?.status);
  check("firewall off + no BitLocker shows Security at risk", dev?.compliance === "at_risk", dev?.compliance);
  const pages = await Promise.all(["overview", "security", "alerts", "changes", "commands", "performance", "hardware", "processes", "applications", "services", "network", "events", "activity"].map((t) => consoleReq("GET", `/devices/${dev.id}?tab=${t}`)));
  check("all 13 device tabs load", pages.every((p) => p.status === 200), pages.map((p) => p.status).join(","));
  check("security tab explains the failed checks", pages[1].text.includes("Firewall on") && pages[1].text.includes("How to fix"));
  check("software inventory lists Chrome", (await consoleReq("GET", "/software?q=Chrome")).text.includes("Google Chrome"));

  // 5. Alerts
  const alertsPage = await consoleReq("GET", "/alerts");
  check("low-disk alert raised", alertsPage.text.includes(`Low disk space on ${host}`));
  check("stopped Defender service alert raised", alertsPage.text.includes(`Microsoft Defender Antivirus Service stopped on ${host}`));
  const ci2 = await gatewayReq("POST", "/api/agent/checkin", { body: { ...body, inventory: undefined, posture: undefined }, credential: cred, fingerprint });
  const openNow = (await consoleReq("GET", `/api/alerts?deviceId=${dev.id}`)).json.alerts;
  check("repeat check-in does not duplicate alerts", ci2.status === 200 && openNow.filter((x) => x.type === "LOW_DISK").length === 1 && openNow.find((x) => x.type === "LOW_DISK").occurrences >= 2, `${openNow.filter((x) => x.type === "LOW_DISK").length} open`);
  const okBody = { ...body, facts: facts(host, 50), metrics: { ...body.metrics, diskPercent: 50 }, inventory: { services: [{ name: "WinDefend", displayName: "Microsoft Defender Antivirus Service", state: "Running", startType: "Automatic" }] }, posture: undefined };
  await gatewayReq("POST", "/api/agent/checkin", { body: okBody, credential: cred, fingerprint });
  const after = await consoleReq("GET", "/alerts");
  check("alerts close themselves when the problem clears", !after.text.includes(`Low disk space on ${host}`) && !after.text.includes(`Defender Antivirus Service stopped on ${host}`));

  // 5b. "What changed?" timeline
  const changedBody = {
    ...okBody,
    facts: { ...facts(host, 50), osBuild: "26100.2894", ipAddress: "192.168.1.77" },
    inventory: {
      applications: [{ name: "Google Chrome", version: "132.0.6834.83", publisher: "Google LLC", installDate: "20250115" }, { name: "AnyDesk", version: "9.0.4", publisher: "AnyDesk Software GmbH", installDate: "" }],
      services: [{ name: "WinDefend", displayName: "Microsoft Defender Antivirus Service", state: "Running", startType: "Automatic" }, { name: "AnyDesk", displayName: "AnyDesk Service", state: "Running", startType: "Automatic" }],
    },
    posture: { ...body.posture, defender: { ...body.posture.defender, realTimeProtection: false }, firewall: { domain: true, private: true, public: true }, updates: { ...body.posture.updates, lastInstalledKb: "KB5050009" } },
  };
  check("check-in with changes accepted", (await gatewayReq("POST", "/api/agent/checkin", { body: changedBody, credential: cred, fingerprint })).status === 200);
  const chCsv = (await consoleReq("GET", `/api/export/changes?device=${dev.id}`)).text;
  check("software update, install and removal are recorded", chCsv.includes("Google Chrome updated (131.0.6778.140 to 132.0.6834.83)") && chCsv.includes("AnyDesk installed (9.0.4)") && chCsv.includes("7-Zip 24.08 (x64) removed"), chCsv.slice(0, 300));
  check("new and removed services are recorded", chCsv.includes("AnyDesk Service (AnyDesk) added") && chCsv.includes("Print Spooler (Spooler) removed"));
  check("Windows update is recorded", chCsv.includes("Windows updated (24H2 build 26100.2605 to 24H2 build 26100.2894)") && chCsv.includes("Windows update KB5050009 installed,"));
  check("security settings turned on and off are recorded", chCsv.includes("Firewall (Public) turned on") && chCsv.includes("Real-time protection turned off"));
  check("IP address change is recorded", chCsv.includes("IP address changed (192.168.1.50 to 192.168.1.77)"));
  const rowsBefore = chCsv.trim().split("\n").length;
  await gatewayReq("POST", "/api/agent/checkin", { body: changedBody, credential: cred, fingerprint });
  const rowsAfter = (await consoleReq("GET", `/api/export/changes?device=${dev.id}`)).text.trim().split("\n").length;
  check("an unchanged report records nothing new", rowsAfter === rowsBefore, `${rowsBefore} then ${rowsAfter}`);
  const chTab = await consoleReq("GET", `/devices/${dev.id}?tab=changes`);
  check("Changes tab shows the timeline", chTab.status === 200 && chTab.text.includes("Google Chrome updated") && chTab.text.includes("What changed on this PC"));
  check("Changes tab filters by category", !(await consoleReq("GET", `/devices/${dev.id}?tab=changes&category=SECURITY`)).text.includes("Google Chrome updated"));

  // 6. Remote commands
  const cmds = await consoleReq("GET", `/api/devices/${dev.id}/commands`);
  check("command catalogue lists approved diagnostics", cmds.json?.templates?.some((t) => t.key === "get-disk-space"));
  check("arbitrary scripts are refused", (await consoleReq("POST", `/api/devices/${dev.id}/commands`, { templateKey: "Invoke-Expression", parameters: {} })).status === 422);
  check("parameter injection is refused", (await consoleReq("POST", `/api/devices/${dev.id}/commands`, { templateKey: "test-dns", parameters: { Hostname: "a.com; Remove-Item C:\\" } })).status === 422);
  check("disruptive command needs confirmation", (await consoleReq("POST", `/api/devices/${dev.id}/commands`, { templateKey: "restart-computer", parameters: {} })).status === 428);
  const q = await consoleReq("POST", `/api/devices/${dev.id}/commands`, { templateKey: "test-connectivity", parameters: { Target: "intranet.local", Port: "443" } });
  check("queue an approved command", q.status === 201);
  const ci3 = await gatewayReq("POST", "/api/agent/checkin", { body: { ...okBody, inventory: undefined }, credential: cred, fingerprint });
  check("check-in tells the agent a job is waiting", ci3.json?.pendingJobs === 1);
  const jobs = await gatewayReq("POST", "/api/agent/jobs", { body: {}, credential: cred, fingerprint });
  const job = jobs.json?.jobs?.[0];
  check("agent receives the script and typed parameters", job?.script?.includes("Test-NetConnection") && job?.parameters?.Port === 443);
  check("a job is handed out only once", (await gatewayReq("POST", "/api/agent/jobs", { body: {}, credential: cred, fingerprint })).json?.jobs?.length === 0);
  await gatewayReq("POST", `/api/agent/jobs/${job.id}`, { body: { status: "RUNNING" }, credential: cred, fingerprint });
  await gatewayReq("POST", `/api/agent/jobs/${job.id}`, { body: { status: "SUCCEEDED", exitCode: 0, stdout: '{"TcpTestSucceeded":true}' }, credential: cred, fingerprint });
  const done = await consoleReq("GET", `/api/commands/${job.id}`);
  check("result and output reach the console", done.json?.job?.status === "SUCCEEDED" && done.json.job.stdout.includes("TcpTestSucceeded"));

  // 7. Tickets from alerts
  await gatewayReq("POST", "/api/agent/checkin", { body, credential: cred, fingerprint }); // disk 96% again
  const active = (await consoleReq("GET", `/api/alerts?deviceId=${dev.id}`)).json?.alerts ?? [];
  const disk = active.find((x) => x.type === "LOW_DISK");
  check("low-disk alert opens again when the problem returns", !!disk);
  check("acknowledge an alert", (await consoleReq("PATCH", `/api/alerts/${disk.id}`, { status: "ACKNOWLEDGED" })).status === 200);
  const fromAlert = await consoleReq("PATCH", `/api/alerts/${disk.id}`, { createTicket: true });
  check("create a ticket from an alert", fromAlert.status === 200 && !!fromAlert.json?.ticketId);
  const acked = (await consoleReq("GET", `/api/alerts?deviceId=${dev.id}`)).json.alerts.find((x) => x.id === disk.id);
  const mine = (await consoleReq("GET", "/alerts?view=mine")).text;
  const devAlerts = (await consoleReq("GET", `/devices/${dev.id}?tab=alerts`)).text;
  check("alert shows what changed before it", [mine, devAlerts].every((t) => t.includes("What changed in the 24 hours before this") && t.includes("Likely related")), [mine, devAlerts].map((t) => [t.includes("What changed in the 24 hours before this"), t.includes("Likely related"), t.includes("No changes recorded on this PC")].join("/")).join(" | "));
  const tkText = (await consoleReq("GET", `/tickets/${fromAlert.json.ticketId}`)).text;
  check("ticket from an alert lists the changes before it", tkText.includes("Changes on this device in the 24 hours before the alert") && tkText.includes("AnyDesk"), tkText.slice(0, 200));
  check("acknowledged alert is assigned and linked to the ticket", acked.status === "ACKNOWLEDGED" && !!acked.assigneeId && acked.ticketId === fromAlert.json.ticketId);
  check("resolve an alert", (await consoleReq("PATCH", `/api/alerts/${disk.id}`, { status: "RESOLVED" })).status === 200);
  const t = await consoleReq("POST", "/api/tickets", { title: `Disk full on ${host}`, description: "User reports they cannot save files.", priority: "HIGH", deviceId: dev.id });
  check("create a ticket linked to the device", t.status === 201);
  check("resolving needs a resolution note", (await consoleReq("PATCH", `/api/tickets/${t.json.ticket.id}`, { status: "RESOLVED" })).status === 422);
  check("add a note to the ticket", (await consoleReq("POST", `/api/tickets/${t.json.ticket.id}/comments`, { body: "Ran Disk Cleanup, freed 30 GB." })).status === 201);
  check("resolve with a note", (await consoleReq("PATCH", `/api/tickets/${t.json.ticket.id}`, { status: "RESOLVED", resolution: "Cleared temp files." })).status === 200);
  const tp = await consoleReq("GET", `/tickets/${t.json.ticket.id}`);
  check("ticket page shows notes and history", tp.text.includes("Ran Disk Cleanup") && tp.text.includes("status: OPEN"));

  // 8. Exports
  const csv = await consoleReq("GET", "/api/export/devices");
  check("device CSV export downloads", csv.status === 200 && csv.headers.get("content-disposition")?.includes(".csv") && csv.text.includes(host));
  check("software CSV export downloads", (await consoleReq("GET", "/api/export/software")).text.includes("Google Chrome"));

  // 9. Removal: agent is told to uninstall itself
  if (process.env.KEEP_DEVICE) return console.log(`Kept ${host} (${dev.id}) for inspection.`);
  check("remove device requires typing the hostname", (await consoleReq("DELETE", `/api/devices/${dev.id}`, { confirmHostname: "wrong" })).status === 422);
  check("remove device", (await consoleReq("DELETE", `/api/devices/${dev.id}`, { confirmHostname: host })).status === 200);
  check("removed device's agent gets 410 Gone and uninstalls", (await gatewayReq("POST", "/api/agent/checkin", { body, credential: cred, fingerprint })).status === 410);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

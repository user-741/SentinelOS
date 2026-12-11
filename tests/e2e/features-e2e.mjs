// End-to-end test of patching, software deployment, automation, notifications and Remote Desktop
// against a running SentinelOS desktop app. Acts as the agent (pinned HTTPS to the gateway) and
// runs a local webhook receiver and SMTP server to check notifications arrive.
// Usage: CONSOLE=http://127.0.0.1:47310 GATEWAY=https://127.0.0.1:47320 EMAIL=<admin> PASSWORD=<pw> node tests/e2e/features-e2e.mjs
import https from "node:https";
import http from "node:http";
import crypto from "node:crypto";
import { SMTPServer } from "smtp-server";

const CONSOLE = process.env.CONSOLE ?? "http://127.0.0.1:47310";
const GATEWAY = process.env.GATEWAY ?? "https://127.0.0.1:47320";
const HOOK_PORT = 47391, SMTP_PORT = 47392;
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

const facts = (host, os = "Windows 11 Pro", disk = 50) => ({ hostname: host, osName: os, osVersion: "24H2", osBuild: "26100.2605", manufacturer: "Dell Inc.", model: "Latitude 7440", serialNumber: "F" + host, cpuModel: "Intel Core i7", cpuCores: 8, totalRamBytes: 17179869184, totalDiskBytes: 512110190592, freeDiskBytes: 512110190592 * (1 - disk / 100), ipAddress: "192.168.1.50", macAddress: "00-15-5D-01-02-04", uptimeSec: 3600 });
const metrics = (disk = 50) => ({ cpuPercent: 10, memoryPercent: 40, diskPercent: disk, processCount: 120 });
const posture = (rdp) => ({ defender: { antivirusEnabled: true, realTimeProtection: true, signatureAgeDays: 0 }, firewall: { domain: true, private: true, public: true }, bitlocker: { protection: "On" }, updates: { rebootRequired: false }, remoteDesktop: { enabled: rdp, nla: true, port: 3389 } });
const services = (defender) => [{ name: "WinDefend", displayName: "Microsoft Defender Antivirus Service", state: defender, startType: "Automatic" }, { name: "Dnscache", displayName: "DNS Client", state: "Running", startType: "Automatic" }];

async function main() {
  // Local receivers for notifications
  const hooks = [];
  const hookServer = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => { hooks.push({ path: req.url, body: b }); res.writeHead(200); res.end("ok"); });
  }).listen(HOOK_PORT, "127.0.0.1");
  const mails = [];
  const smtp = new SMTPServer({ authOptional: true, disabledCommands: ["STARTTLS"], onData(stream, session, cb) { let b = ""; stream.on("data", (c) => (b += c)); stream.on("end", () => { mails.push(b); cb(); }); } });
  smtp.listen(SMTP_PORT, "127.0.0.1");

  check("administrator signs in", (await consoleReq("POST", "/api/auth/login", { email: process.env.EMAIL, password: process.env.PASSWORD })).status === 200);

  // Two PCs: a Pro and a Home
  const tok = await consoleReq("POST", "/api/enrollment-tokens", { maxUses: 10 });
  const token = /-Token '(set_[^']+)'/.exec(tok.json.command)[1];
  const fingerprint = /\$fp='([A-F0-9]{64})'/.exec(tok.json.command)[1];
  const host = "FEAT-PRO-" + Math.floor(Math.random() * 9000 + 1000);
  const home = "FEAT-HOME-" + Math.floor(Math.random() * 9000 + 1000);
  const e1 = await gatewayReq("POST", "/api/agent/enroll", { body: { token, agentId: crypto.randomUUID(), agentVersion: "0.5.0", facts: facts(host) }, fingerprint });
  const e2 = await gatewayReq("POST", "/api/agent/enroll", { body: { token, agentId: crypto.randomUUID(), agentVersion: "0.5.0", facts: facts(home, "Windows 11 Home") }, fingerprint });
  const cred = e1.json.credential, cred2 = e2.json.credential;
  const checkin = (body, c = cred) => gatewayReq("POST", "/api/agent/checkin", { body: { agentVersion: "0.5.0", ...body }, credential: c, fingerprint });
  await checkin({ facts: facts(host), metrics: metrics(), inventory: { applications: [{ name: "Notepad++", version: "8.6" }], services: services("Running") }, posture: posture(false) });
  await checkin({ facts: facts(home, "Windows 11 Home"), metrics: metrics(), posture: posture(false) }, cred2);
  const devs = (await consoleReq("GET", `/api/devices?q=FEAT-`)).json?.rows ?? (await consoleReq("GET", `/api/devices?q=FEAT-`)).json?.devices ?? [];
  const dev = devs.find((d) => d.hostname === host);
  const devHome = devs.find((d) => d.hostname === home);
  check("two test PCs enrolled", !!dev && !!devHome, `${devs.length} found`);

  /* ---------- Notifications ---------- */
  check("email server saves", (await consoleReq("PUT", "/api/notifications/smtp", { host: "127.0.0.1", port: SMTP_PORT, secure: false, from: "SentinelOS <alerts@e2e.test>" })).status === 200);
  check("a webhook must be https (or this computer)", (await consoleReq("POST", "/api/notifications", { name: "Bad", kind: "SLACK", target: "http://hooks.example.com/x" })).status === 422);
  check("an email channel needs real addresses", (await consoleReq("POST", "/api/notifications", { name: "Bad", kind: "EMAIL", target: "not-an-address" })).status === 422);
  const slack = await consoleReq("POST", "/api/notifications", { name: "E2E Slack", kind: "SLACK", target: `http://127.0.0.1:${HOOK_PORT}/slack`, minSeverity: "WARNING", notifyResolved: true });
  const teams = await consoleReq("POST", "/api/notifications", { name: "E2E Teams", kind: "TEAMS", target: `http://127.0.0.1:${HOOK_PORT}/teams`, minSeverity: "CRITICAL" });
  const mail = await consoleReq("POST", "/api/notifications", { name: "E2E Email", kind: "EMAIL", target: "it@e2e.test, boss@e2e.test", minSeverity: "CRITICAL" });
  check("add Slack, Teams and email channels", [slack, teams, mail].every((r) => r.status === 201));
  check("Slack test arrives", (await consoleReq("POST", `/api/notifications/${slack.json.id}/test`)).status === 200 && hooks.some((h) => h.path === "/slack" && JSON.parse(h.body).text?.includes("Test notification")));
  const tt = await consoleReq("POST", `/api/notifications/${teams.json.id}/test`);
  check("Teams test arrives as an Adaptive Card", tt.status === 200 && hooks.some((h) => h.path === "/teams" && JSON.parse(h.body).attachments?.[0]?.content?.type === "AdaptiveCard"));
  const mt = await consoleReq("POST", `/api/notifications/${mail.json.id}/test`);
  check("email test arrives", mt.status === 200 && (await until(() => mails.find((m) => m.includes("Test notification")), 10_000, 500)) !== null, `HTTP ${mt.status} ${mt.text.slice(0, 120)}`);
  const settings = (await consoleReq("GET", "/settings")).text;
  check("Settings hides the secret part of webhook links", settings.includes("http://127.0.0.1:47391/...") && !settings.includes("/slack"));

  /* ---------- Automation ---------- */
  const misuse = await consoleReq("POST", "/api/automation", { name: "Bad", trigger: "ALERT", alertType: "LOW_DISK", templateKey: "restart-service", parameters: { ServiceName: "{stopped service}" } });
  check("\"the service that stopped\" only works for service alerts", misuse.status === 422);
  check("automations can't run unapproved commands", (await consoleReq("POST", "/api/automation", { name: "Bad", trigger: "SCHEDULE", scheduleKind: "DAILY", timeOfDay: "03:00", templateKey: "Invoke-Expression" })).status === 422);
  const autoSvc = await consoleReq("POST", "/api/automation", { name: "E2E restart stopped services", trigger: "ALERT", alertType: "SERVICE_STOPPED", cooldownMinutes: 60, targetKind: "DEVICES", targetDeviceIds: [dev.id], templateKey: "restart-service", parameters: { ServiceName: "{stopped service}" } });
  check("create an alert automation", autoSvc.status === 201, autoSvc.text.slice(0, 120));
  const autoScan = await consoleReq("POST", "/api/automation", { name: "E2E daily scan", trigger: "SCHEDULE", scheduleKind: "DAILY", timeOfDay: "03:00", targetKind: "DEVICES", targetDeviceIds: [dev.id], templateKey: "scan-windows-updates" });
  check("create a scheduled automation with its next run worked out", autoScan.status === 201 && new Date(autoScan.json.workflow.nextRunAt).getHours() === 3);
  const runNow = await consoleReq("POST", `/api/automation/${autoScan.json.workflow.id}/run`);
  check("Run now queues it on its PCs", runNow.status === 201 && runNow.json.queued === 1, runNow.text.slice(0, 120));

  // Defender stops and the disk fills: two critical alerts
  await checkin({ facts: facts(host, "Windows 11 Pro", 96), metrics: metrics(96), inventory: { applications: [{ name: "Notepad++", version: "8.6" }, { name: "Steam", version: "2.10" }], services: services("Stopped") }, posture: posture(false) });
  const restartJob = await until(async () => (await consoleReq("GET", `/api/devices/${dev.id}/commands`)).json?.history?.find((h) => h.template.key === "restart-service" && h.parameters?.ServiceName === "WinDefend"));
  check("the alert automation queues a restart of the service that stopped", !!restartJob);
  const slackAlert = await until(() => hooks.find((h) => h.path === "/slack" && h.body.includes("Microsoft Defender Antivirus Service stopped")), 60_000);
  check("Slack gets the new alert within a minute", !!slackAlert);
  check("the notification says what changed before the alert", !!slackAlert && slackAlert.body.includes("Steam installed"));
  const mailAlert = await until(() => mails.find((m) => m.includes("Low disk space on " + host)), 60_000);
  check("email gets the critical alert", !!mailAlert);
  // Cooldown: the alert clearing and coming back within the hour doesn't run it again
  await checkin({ facts: facts(host), metrics: metrics(), inventory: { services: services("Running") } });
  await checkin({ facts: facts(host), metrics: metrics(), inventory: { services: services("Stopped") } });
  await sleep(35_000);
  const restarts = (await consoleReq("GET", `/api/devices/${dev.id}/commands`)).json.history.filter((h) => h.template.key === "restart-service").length;
  check("the automation waits before running again on the same PC", restarts === 1, `${restarts} restarts`);
  const autoPage = (await consoleReq("GET", `/automation/${autoSvc.json.workflow.id}`)).text;
  check("automation history lists the run", autoPage.includes(host) && autoPage.includes("Alert"));

  /* ---------- Windows updates ---------- */
  check("installing updates needs confirmation", (await consoleReq("POST", "/api/updates", { action: "install", deviceIds: [dev.id] })).status === 428);
  const scan = await consoleReq("POST", "/api/updates", { action: "scan", deviceIds: [dev.id] });
  check("queue an update check", scan.status === 200 && scan.json.queued === 1);
  const jobs1 = (await gatewayReq("POST", "/api/agent/jobs", { body: {}, credential: cred, fingerprint })).json.jobs;
  const bg1 = jobs1.filter((j) => j.background);
  check("long commands are sent as background jobs, one at a time", bg1.length === 1 && jobs1.some((j) => j.name === "Restart a Windows service" && !j.background), jobs1.map((j) => `${j.name}:${j.background}`).join(", "));
  const scanOut = '﻿{"scannedAt":"' + new Date().toISOString() + '","count":2,"updates":[{"id":"u-1","kb":"KB5050001","title":"2026-12 Cumulative Update for Windows 11 Version 24H2","severity":"Critical","categories":["Security Updates"],"sizeBytes":812000000},{"id":"u-2","kb":"KB5050002","title":"Update for Microsoft Defender","severity":"","categories":"Definition Updates","sizeBytes":1200000}]}';
  check("the PC reports its scan", (await gatewayReq("POST", `/api/agent/jobs/${bg1[0].id}`, { body: { status: "SUCCEEDED", exitCode: 0, stdout: scanOut }, credential: cred, fingerprint })).status === 200);
  const jobs2 = (await gatewayReq("POST", "/api/agent/jobs", { body: {}, credential: cred, fingerprint })).json.jobs;
  check("the next background job is handed out once the first finishes", jobs2.length === 1 && jobs2[0].background);
  await gatewayReq("POST", `/api/agent/jobs/${jobs2[0].id}`, { body: { status: "SUCCEEDED", exitCode: 0, stdout: scanOut }, credential: cred, fingerprint });
  const updPage = (await consoleReq("GET", "/updates?filter=security")).text;
  check("Updates page lists the PC as missing a security update", updPage.includes(host));
  const secTab = (await consoleReq("GET", `/devices/${dev.id}?tab=security`)).text;
  check("the PC's Security tab lists the missing updates", secTab.includes("KB5050001") && secTab.includes("KB5050002") && secTab.includes("Cumulative Update"));
  const inst = await consoleReq("POST", "/api/updates", { action: "install", deviceIds: [dev.id], scope: "Security", restart: "Never", confirm: true });
  check("queue installing security updates", inst.status === 200 && inst.json.queued === 1);
  const jobs3 = (await gatewayReq("POST", "/api/agent/jobs", { body: {}, credential: cred, fingerprint })).json.jobs;
  const ij = jobs3.find((j) => j.name === "Install Windows updates");
  check("the PC receives the install with its settings", !!ij && ij.background && ij.parameters.Scope === "Security" && ij.parameters.Restart === "Never" && ij.timeoutSec >= 3600);
  await gatewayReq("POST", `/api/agent/jobs/${ij.id}`, { body: { status: "SUCCEEDED", exitCode: 0, stdout: '{"installed":{"kb":"KB5050001","title":"2026-12 Cumulative Update","resultCode":2},"failed":[],"rebootRequired":true,"restartScheduled":false}' }, credential: cred, fingerprint });
  const afterInst = (await consoleReq("GET", `/devices/${dev.id}?tab=security`)).text;
  check("installed updates drop off the list and the result is shown", !afterInst.includes("KB5050001") && afterInst.includes("KB5050002") && afterInst.includes("1 installed"));
  const ci = await checkin({ facts: facts(host), metrics: metrics() });
  check("after installing, the PC is asked for a fresh inventory", ci.json?.inventoryWanted === true);
  const rescan = (await consoleReq("GET", `/api/devices/${dev.id}/commands`)).json.history.find((h) => h.template.key === "scan-windows-updates" && h.status === "QUEUED");
  check("and a new update check is queued", !!rescan);

  /* ---------- Software deployment ---------- */
  check("a winget ID with spaces or symbols is refused", (await consoleReq("POST", "/api/packages", { kind: "WINGET", name: "Bad", wingetId: "Google Chrome; x" })).status === 422);
  check("an MSI without a proper SHA-256 is refused", (await consoleReq("POST", "/api/packages", { kind: "MSI", name: "Bad", msiUrl: "https://example.org/a.msi", msiSha256: "abc" })).status === 422);
  const pkg = await consoleReq("POST", "/api/packages", { kind: "WINGET", name: "E2E 7-Zip", wingetId: "7zip.7zip" });
  const msi = await consoleReq("POST", "/api/packages", { kind: "MSI", name: "E2E MSI", msiUrl: "https://example.org/a.msi?sig=1&x=2", msiSha256: "a".repeat(64) });
  check("add winget and MSI apps to the library", pkg.status === 201 && msi.status === 201);
  check("an MSI can't be removed without its product code", (await consoleReq("POST", "/api/deployments", { packageId: msi.json.package.id, action: "UNINSTALL", deviceIds: [dev.id], confirm: true })).status === 422);
  check("deploying needs confirmation", (await consoleReq("POST", "/api/deployments", { packageId: pkg.json.package.id, action: "INSTALL", deviceIds: [dev.id] })).status === 428);
  const dep = await consoleReq("POST", "/api/deployments", { packageId: pkg.json.package.id, action: "INSTALL", deviceIds: [dev.id, devHome.id], confirm: true });
  check("deploy to two PCs", dep.status === 201 && dep.json.queued === 2);
  // Finish the queued rescan first (one background job at a time), then the install arrives.
  let installJob = null;
  for (let i = 0; i < 4 && !installJob; i++) {
    const js = (await gatewayReq("POST", "/api/agent/jobs", { body: {}, credential: cred, fingerprint })).json.jobs;
    for (const j of js) {
      if (j.name === "Install an app (winget)") installJob = j;
      else await gatewayReq("POST", `/api/agent/jobs/${j.id}`, { body: { status: "SUCCEEDED", exitCode: 0, stdout: '{"updates":[]}' }, credential: cred, fingerprint });
    }
  }
  check("the PC receives the winget install", !!installJob && installJob.parameters.PackageId === "7zip.7zip" && installJob.background);
  await gatewayReq("POST", `/api/agent/jobs/${installJob.id}`, { body: { status: "FAILED", exitCode: 2, stderr: "winget (App Installer) is not available on this PC. Install App Installer from the Microsoft Store, or use an MSI package instead." }, credential: cred, fingerprint });
  const msiDep = await consoleReq("POST", "/api/deployments", { packageId: msi.json.package.id, action: "INSTALL", deviceIds: [devHome.id], confirm: true });
  // The Home PC has the winget install first; once it's done, the MSI install is handed out.
  const homeJobs = (await gatewayReq("POST", "/api/agent/jobs", { body: {}, credential: cred2, fingerprint })).json.jobs;
  const wj = homeJobs.find((j) => j.name === "Install an app (winget)");
  check("the second PC gets one background job at a time", homeJobs.length === 1 && !!wj);
  if (wj) await gatewayReq("POST", `/api/agent/jobs/${wj.id}`, { body: { status: "SUCCEEDED", exitCode: 0, stdout: "Successfully installed" }, credential: cred2, fingerprint });
  const homeJobs2 = (await gatewayReq("POST", "/api/agent/jobs", { body: {}, credential: cred2, fingerprint })).json.jobs;
  check("MSI links with & reach the PC intact (passed by file, not command line)", homeJobs2.some((j) => j.parameters?.Url === "https://example.org/a.msi?sig=1&x=2" && j.background));
  const depPage = (await consoleReq("GET", `/software/deployments/${dep.json.deploymentId}`)).text;
  check("the deployment page shows each PC's result and why one failed", depPage.includes("1 done, 1 failed") && depPage.includes("winget (App Installer) is not available"));
  check("deployment history lists it", (await consoleReq("GET", "/software/deployments")).text.includes("E2E 7-Zip") && msiDep.status === 201);

  /* ---------- Remote Desktop ---------- */
  check("Remote Desktop is refused on Windows Home", /remote control/.test((await consoleReq("POST", `/api/devices/${devHome.id}/remote`, { reason: "Testing" })).json?.error ?? ""));
  check("Remote Desktop is refused while it's off", (await consoleReq("POST", `/api/devices/${dev.id}/remote`, { reason: "Testing" })).status === 409);
  check("turning it on needs confirmation", (await consoleReq("POST", `/api/devices/${dev.id}/commands`, { templateKey: "enable-remote-desktop", parameters: {} })).status === 428);
  check("turn Remote Desktop on", (await consoleReq("POST", `/api/devices/${dev.id}/commands`, { templateKey: "enable-remote-desktop", parameters: {}, confirm: true })).status === 201);
  await checkin({ facts: facts(host), metrics: metrics(), inventory: { services: services("Running") }, posture: posture(true) });
  check("connecting needs a reason for the audit log", (await consoleReq("POST", `/api/devices/${dev.id}/remote`, { reason: "" })).status === 422);
  const rdp = await fetch(`${CONSOLE}/api/devices/${dev.id}/remote`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ reason: "E2E helping with Outlook" }) });
  const rdpText = await rdp.text();
  check("Connect returns a Remote Desktop file for the PC", rdp.status === 200 && rdp.headers.get("content-type") === "application/x-rdp" && rdpText.includes("full address:s:192.168.1.50") && rdpText.includes("prompt for credentials:i:1"));
  const audit = (await consoleReq("GET", `/devices/${dev.id}?tab=activity`)).text;
  check("the connection is in the PC's activity log", audit.includes("Opened Remote Desktop"));
  check("Remote Desktop being turned on is on the change timeline", (await consoleReq("GET", `/api/export/changes?device=${dev.id}`)).text.includes("Remote Desktop turned on"));

  /* ---------- Cleared alerts ---------- */
  await checkin({ facts: facts(host), metrics: metrics(), inventory: { services: services("Running") } });
  check("Slack is told when the alert clears", !!(await until(() => hooks.find((h) => h.path === "/slack" && h.body.includes("[Resolved]")), 60_000)));
  check("Teams (critical only) didn't get warnings", !hooks.some((h) => h.path === "/teams" && h.body.includes("[Warning]") && !h.body.includes("Test notification")));

  /* ---------- Exports and pages ---------- */
  const sw = await consoleReq("GET", "/api/export/software");
  check("the software export includes every row", sw.status === 200 && sw.text.includes("Notepad++") && sw.text.split("\r\n").length > 2);
  for (const p of ["/updates", "/software/library", "/software/deployments", "/automation", "/settings"]) check(`${p} loads`, (await consoleReq("GET", p)).status === 200);

  // Clean up (KEEP_DATA=1 keeps everything for a look in the console)
  if (!process.env.KEEP_DATA) for (const d of [dev, devHome]) await consoleReq("DELETE", `/api/devices/${d.id}`, { confirmHostname: d.hostname });
  if (!process.env.KEEP_DATA) for (const w of [autoSvc, autoScan]) if (w.json?.workflow) await consoleReq("DELETE", `/api/automation/${w.json.workflow.id}`);
  if (!process.env.KEEP_DATA) for (const c of [slack, teams, mail]) if (c.json?.id) await consoleReq("DELETE", `/api/notifications/${c.json.id}`);
  if (!process.env.KEEP_DATA) for (const p of [pkg, msi]) if (p.json?.package) await consoleReq("DELETE", `/api/packages/${p.json.package.id}`);
  if (process.env.KEEP_DATA) console.log(`Kept ${host} (${dev.id}) and ${home}`);
  hookServer.close();
  smtp.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });

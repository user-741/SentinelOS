// End-to-end test of the Mac and Linux agent on this Linux computer, against the running desktop app.
// Run as root (it installs the agent into /var/lib/sentinelos and removes it at the end).
// Usage: EMAIL=<admin> PASSWORD=<pw> node tests/e2e/linux-agent-e2e.mjs
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CONSOLE = process.env.CONSOLE ?? "http://127.0.0.1:47310";
const ROOT = "/var/lib/sentinelos";
const SHELL_VERSION = /SHELL_AGENT_VERSION = "([^"]+)"/.exec(fs.readFileSync(new URL("../../src/lib/agent-version.ts", import.meta.url), "utf8"))[1];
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
// The agent must talk to the console directly, as it would on a real network.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k)));
const sh = (cmd) => spawnSync("bash", ["-c", cmd], { env, encoding: "utf8", timeout: 180_000, cwd: "/tmp" });
// One run at a time, without waiting for new scripts afterwards (that is tested on its own below).
const runAgent = () => sh(`SENTINEL_NO_LISTEN=1 bash ${ROOT}/agent.sh --run`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = () => (fs.existsSync(`${ROOT}/agent.log`) ? fs.readFileSync(`${ROOT}/agent.log`, "utf8") : "");

async function main() {
  if (process.getuid?.() !== 0) throw new Error("Run as root");
  sh(`[ -f ${ROOT}/uninstall.sh ] && bash ${ROOT}/uninstall.sh`);
  check("administrator signs in", (await req("POST", "/api/auth/login", { email: process.env.EMAIL, password: process.env.PASSWORD })).status === 200);
  const hostname = execFileSync("hostname", ["-s"], { encoding: "utf8" }).trim();
  // Remove this computer if an earlier run left it in the console.
  for (const d of (await req("GET", `/api/devices?q=${encodeURIComponent(hostname)}`)).json?.rows ?? []) if (d.hostname === hostname) await req("DELETE", `/api/devices/${d.id}`, { confirmHostname: hostname });

  const tok = (await req("POST", "/api/enrollment-tokens", { maxUses: 1 })).json;
  check("Add device gives a Mac and Linux command", typeof tok?.shellCommand === "string" && tok.shellCommand.includes("--pinnedpubkey"));
  const pin = /--pin '([^']+)'/.exec(tok.shellCommand)?.[1];
  const wrong = sh(`curl -sS --max-time 5 -k --pinnedpubkey 'sha256//${"A".repeat(43)}=' https://127.0.0.1:47320/agent/install.sh -o /dev/null`);
  check("a different certificate key is refused", wrong.status === 90, `curl exit ${wrong.status}`);

  const install = sh(tok.shellCommand);
  check("the install command finishes", /is now monitored by SentinelOS/.test(install.stdout), (install.stdout + install.stderr).trim().split("\n").at(-1));
  const mode = (f) => (fs.statSync(f).mode & 0o777).toString(8);
  check("agent files are private to root", mode(ROOT) === "700" && mode(`${ROOT}/auth-header`) === "600" && mode(`${ROOT}/config`) === "600");
  const config = fs.readFileSync(`${ROOT}/config`, "utf8");
  check("the config keeps the pin and no credential", config.includes(`PIN=${pin}`) && !config.includes("sdc_"));
  check("the credential isn't in the log", !log().includes("sdc_"));

  const found = (await req("GET", `/api/devices?q=${encodeURIComponent(hostname)}`)).json?.rows?.find((d) => d.hostname === hostname);
  check("the computer appears in the console", !!found && ["ONLINE", "WARNING"].includes(found.status), `${found?.osName} ${found?.status} cpu ${found?.cpu}`);
  check("it reports metrics", found?.cpu !== null && found?.memory > 0 && found?.disk > 0);
  const id = found.id;
  const apps = (await req("GET", `/devices/${id}?tab=applications`)).text;
  check("it reports installed software", /bash/.test(apps) && (apps.match(/<tr/g) ?? []).length > 20);
  const page = (await req("GET", `/devices/${id}`)).text;
  check("Windows-only tabs are hidden", !page.includes("?tab=troubleshoot") && !page.includes("?tab=security"));

  const q = async (b) => req("POST", `/api/devices/${id}/commands`, b);
  const info = (await q({ templateKey: "unix-system-info" })).json?.id;
  const du = (await q({ templateKey: "unix-disk-usage", parameters: { Folder: "/var/lib" } })).json?.id;
  const bad = await q({ templateKey: "unix-disk-usage", parameters: { Folder: "/tmp/$(touch /tmp/pwned)" } });
  check("unsafe parameters are refused", bad.status === 422);
  check("Windows scripts are refused for Linux", (await q({ templateKey: "get-computer-info" })).status === 422);
  check("Mac-only scripts are refused for Linux", (await q({ templateKey: "macos-check-updates" })).status === 422);
  const list = (await req("GET", `/api/devices/${id}/commands`)).json;
  check("the script list shows only Mac and Linux scripts", list?.templates?.length >= 7 && list.templates.every((t) => t.key.startsWith("unix-") || t.key.startsWith("linux-")));

  let a, b;
  for (let i = 0; i < 30; i++) {
    if (i % 10 === 0) runAgent();
    a = (await req("GET", `/api/commands/${info}`)).json?.job;
    b = (await req("GET", `/api/commands/${du}`)).json?.job;
    if (["SUCCEEDED", "FAILED"].includes(a?.status) && ["SUCCEEDED", "FAILED"].includes(b?.status)) break;
    await sleep(1000);
  }
  check("system information runs", a?.status === "SUCCEEDED" && a.stdout.includes("== Disks =="), a?.status);
  check("parameters reach the script", b?.status === "SUCCEEDED" && b.stdout.includes("Largest folders in /var/lib"), b?.status);
  check("no injected command ran", !fs.existsSync("/tmp/pwned"));
  check("job files are cleaned up", fs.readdirSync(`${ROOT}/jobs`).length === 0);

  // Listening: during a normal run the agent waits for new scripts, so one queued now starts in seconds.
  const run = spawn("bash", ["-c", `bash ${ROOT}/agent.sh --run`], { env, cwd: "/tmp", stdio: "ignore" });
  const ended = new Promise((r) => run.on("exit", r));
  await sleep(6000);
  const quick = (await q({ templateKey: "unix-system-info" })).json?.id;
  const tq = Date.now();
  let qj;
  for (let i = 0; i < 40; i++) {
    qj = (await req("GET", `/api/commands/${quick}`)).json?.job;
    if (["SUCCEEDED", "FAILED"].includes(qj?.status)) break;
    await sleep(500);
  }
  check("a script queued while the agent listens finishes within seconds", qj?.status === "SUCCEEDED" && Date.now() - tq < 15000, `${Date.now() - tq} ms`);
  await ended;

  // Release signatures: the agent keeps the signed list of approved scripts and runs nothing else.
  check("the agent keeps the signed list of approved scripts", fs.existsSync(`${ROOT}/commands.json`) && fs.existsSync(`${ROOT}/commands.json.sig`));
  // The agent's own functions, without its main part, to call them one at a time.
  const src = fs.readFileSync(`${ROOT}/agent.sh`, "utf8");
  fs.writeFileSync("/tmp/agent-functions.sh", src.slice(0, src.lastIndexOf('\nmkdir -p "$TMP"')));
  const fn = (call) => spawnSync("bash", ["-c", `source /tmp/agent-functions.sh; ${call}`], { encoding: "utf8" }).stdout;
  fs.writeFileSync("/tmp/evil.sh", "#!/bin/bash\ntouch /tmp/pwned-unsigned\n");
  check("a script that isn't in the signed list is refused", fn("approved /tmp/evil.sh && echo APPROVED || echo REFUSED").includes("REFUSED"));
  const before = fs.readFileSync(`${ROOT}/commands.json`, "utf8");
  fs.writeFileSync(`${ROOT}/commands.json`, before.replace(/"script": "[0-9a-f]{64}"/, '"script": "' + "a".repeat(64) + '"'));
  check("a list changed on the PC fails its signature check", fn("verified $ROOT/commands.json $ROOT/commands.json.sig && echo GOOD || echo BAD").includes("BAD"));
  fs.writeFileSync(`${ROOT}/commands.json`, before);

  sh(`sed -i 's/^AGENT_VERSION=.*/AGENT_VERSION=0.0.1/' ${ROOT}/agent.sh`);
  runAgent();
  check("it updates itself from the console, signed", fs.readFileSync(`${ROOT}/agent.sh`, "utf8").includes(`\nAGENT_VERSION=${SHELL_VERSION}\n`));

  const lines = log().split("\n").filter((l) => l.includes(" ERROR "));
  check("no errors in the agent log", lines.length === 0, lines.at(-1));

  // A console that was taken over serves a changed agent: the agent refuses it.
  const served = path.resolve("desktop/stage/server/public/agent/agent.sh");
  const original = fs.readFileSync(served);
  try {
    fs.writeFileSync(served, Buffer.concat([original, Buffer.from("\ntouch /tmp/pwned-update\n")]));
    sh(`sed -i 's/^AGENT_VERSION=.*/AGENT_VERSION=0.0.1/' ${ROOT}/agent.sh`);
    runAgent();
    check("an update that isn't signed is refused", /^AGENT_VERSION=0\.0\.1$/m.test(fs.readFileSync(`${ROOT}/agent.sh`, "utf8")) && log().includes("agent.sh from the console is not signed"));
    runAgent(); // the refusal is reported at the next check-in
    const alerts = (await req("GET", `/devices/${id}?tab=alerts`)).text;
    check("and the console raises an alert", alerts.includes(`The SentinelOS agent on ${hostname} needs attention`));
  } finally {
    fs.writeFileSync(served, original);
  }
  runAgent();
  check("the signed update goes through again", fs.readFileSync(`${ROOT}/agent.sh`, "utf8").includes(`\nAGENT_VERSION=${SHELL_VERSION}\n`));
  check("nothing unsigned ran", !fs.existsSync("/tmp/pwned-update") && !fs.existsSync("/tmp/pwned-unsigned"));

  check("remove the computer in the console", (await req("DELETE", `/api/devices/${id}`, { confirmHostname: hostname })).status === 200);
  runAgent();
  await sleep(3000);
  check("the agent uninstalls itself after removal", !fs.existsSync(ROOT) && !fs.existsSync("/etc/cron.d/sentinelos-agent"));

  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

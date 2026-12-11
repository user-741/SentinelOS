// End-to-end test of built-in remote control against the running desktop app. The test plays both
// sides: a Windows PC (collects the session command, connects to the relay over the pinned gateway)
// and the technician's viewer (connects to the local relay port from the console's origin).
// Usage: EMAIL=<admin> PASSWORD=<pw> node tests/e2e/remote-control-e2e.mjs
import https from "node:https";
import crypto from "node:crypto";
import WebSocket from "ws";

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
// Opens a socket and collects what arrives; resolves with the socket, or the refusal's status code.
function open(url, options) {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, options);
    ws.inbox = [];
    ws.on("message", (data, binary) => ws.inbox.push(binary ? { binary: Buffer.from(data) } : JSON.parse(data.toString())));
    ws.on("open", () => resolve({ ws }));
    ws.on("unexpected-response", (_r, res) => resolve({ refused: res.statusCode }));
    ws.on("error", (e) => resolve({ error: String(e) }));
  });
}
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return fn(); };
const closed = (ws) => new Promise((r) => (ws.readyState === WebSocket.CLOSED ? r({}) : ws.once("close", (code, reason) => r({ code, reason: reason.toString() }))));

const host = "RC-PC-" + Math.floor(Math.random() * 9000 + 1000);
const facts = { hostname: host, osName: "Windows 11 Home", osVersion: "24H2", osBuild: "26100.2605", cpuCores: 4, totalRamBytes: 8589934592, uptimeSec: 3600, platform: "windows" };
const metrics = { cpuPercent: 5, memoryPercent: 40, diskPercent: 42, processCount: 120 };

async function main() {
  check("technician signs in", (await req("POST", "/api/auth/login", { email: process.env.EMAIL, password: process.env.PASSWORD })).status === 200);
  const tok = /-Token '(set_[^']+)'/.exec((await req("POST", "/api/enrollment-tokens", { maxUses: 1 })).json.command)[1];
  const cred = (await agent("POST", "/api/agent/enroll", { token: tok, agentId: crypto.randomUUID(), agentVersion: "0.8.0", facts })).json?.credential;
  await agent("POST", "/api/agent/checkin", { agentVersion: "0.8.0", facts, metrics }, cred);
  const dev = (await req("GET", `/api/devices?q=${host}`)).json.rows[0];
  check("a Windows Home PC is enrolled and online", !!dev);

  check("a reason is required", (await req("POST", `/api/devices/${dev.id}/remote-control`, { reason: "" })).status === 422);
  const start = await req("POST", `/api/devices/${dev.id}/remote-control`, { reason: "Helping with Outlook" });
  check("remote control starts on Windows Home", start.status === 201 && /^ws:\/\/127\.0\.0\.1:\d+\/remote\/viewer\?token=/.test(start.json?.viewerUrl ?? ""), `HTTP ${start.status} ${start.text.slice(0, 100)}`);
  check("only one session at a time per PC", (await req("POST", `/api/devices/${dev.id}/remote-control`, { reason: "Second try" })).status === 409);
  check("the session command can't be run by hand", (await req("POST", `/api/devices/${dev.id}/commands`, { templateKey: "remote-control-session", parameters: { Token: "x".repeat(50) }, confirm: true })).status === 422);
  check("and isn't offered in the command list", !(await req("GET", `/api/devices/${dev.id}/commands`)).json.templates.some((t) => t.key === "remote-control-session"));

  const viewerUrl = start.json.viewerUrl;
  check("the viewer can't connect from another website", (await open(viewerUrl, { origin: "http://evil.example" })).refused === 403);
  const forged = viewerUrl.replace(/token=[^&]+/, "token=" + encodeURIComponent("eyJ4IjoxfQ.AAAA"));
  check("a forged pass is refused", (await open(forged, { origin: CONSOLE })).refused === 401);
  // The console window itself runs at localhost (its redirects use it), so that is what the viewer sends.
  const v = await open(viewerUrl, { origin: CONSOLE.replace("127.0.0.1", "localhost") });
  check("the technician's viewer connects from the console window", !!v.ws);
  check("and waits for the PC", !!(await until(() => v.ws.inbox.find((m) => m.t === "relay" && m.state === "waiting"))));
  check("the same viewer pass can't be used twice", (await open(viewerUrl, { origin: CONSOLE })).refused === 401);

  // The PC collects its signed session command at its next check-in.
  const job = ((await agent("POST", "/api/agent/jobs", {}, cred)).json?.jobs ?? []).find((j) => j.name === "Remote control session");
  check("the PC gets the signed session command with its own pass", !!job && job.background === true && typeof job.parameters?.Token === "string" && job.parameters.Technician?.length > 0);
  check("the banner shows the technician's name", job?.script.includes("Your screen is being shared with") && job.parameters.Technician !== "");
  const audit = (await req("GET", "/audit")).text;
  check("starting is in the audit log, without the PC's pass", audit.includes("Started remote control") && !audit.includes(job.parameters.Token));

  check("a viewer pass doesn't work for the PC side", (await open(`${GATEWAY.replace("https", "wss")}/remote/agent`, { rejectUnauthorized: false, headers: { authorization: `Bearer ${decodeURIComponent(viewerUrl.split("token=")[1])}` } })).refused === 401);
  const a = await open(`${GATEWAY.replace("https", "wss")}/remote/agent`, { rejectUnauthorized: false, headers: { authorization: `Bearer ${job.parameters.Token}` } });
  check("the PC's helper connects through the pinned gateway", !!a.ws);
  check("the viewer is told the PC joined", !!(await until(() => v.ws.inbox.find((m) => m.t === "relay" && m.state === "connected"))));
  a.ws.send(JSON.stringify({ t: "hello", w: 1920, h: 1080, user: "sam" }));
  const frame = crypto.randomBytes(50_000);
  a.ws.send(frame, { binary: true });
  check("the viewer gets the PC's screen size and user", !!(await until(() => v.ws.inbox.find((m) => m.t === "hello" && m.w === 1920 && m.user === "sam"))));
  const got = await until(() => v.ws.inbox.find((m) => m.binary));
  check("and its screen, byte for byte", !!got && got.binary.equals(frame));

  v.ws.send(JSON.stringify({ t: "m", x: 0.5, y: 0.25 }));
  v.ws.send(JSON.stringify({ t: "k", k: 65, d: true }));
  check("mouse and keyboard reach the PC", !!(await until(() => a.ws.inbox.find((m) => m.t === "m" && m.x === 0.5) && a.ws.inbox.find((m) => m.t === "k" && m.k === 65))));
  v.ws.send(crypto.randomBytes(100), { binary: true });
  v.ws.send(JSON.stringify({ t: "k", k: 66, d: true, pad: "x".repeat(2000) }));
  await new Promise((r) => setTimeout(r, 300));
  check("nothing else from the viewer reaches the PC (binary or oversized messages)", !a.ws.inbox.some((m) => m.binary || m.k === 66));

  const agentClosed = closed(a.ws);
  v.ws.close(1000, "The technician ended the session");
  const end = await Promise.race([agentClosed, new Promise((r) => setTimeout(() => r(null), 3000))]);
  check("ending it on the console disconnects the PC", !!end, end ? end.reason : "still open");
  check("the PC's pass can't be used again", (await open(`${GATEWAY.replace("https", "wss")}/remote/agent`, { rejectUnauthorized: false, headers: { authorization: `Bearer ${job.parameters.Token}` } })).refused === 401);

  // The PC reports how the session ended, and the next one can start.
  await agent("POST", `/api/agent/jobs/${job.id}`, { status: "SUCCEEDED", exitCode: 0, stdout: "The technician ended the session after 1 min." }, cred);
  check("a new session can start afterwards", (await req("POST", `/api/devices/${dev.id}/remote-control`, { reason: "Follow-up" })).status === 201);

  await req("DELETE", `/api/devices/${dev.id}`, { confirmHostname: host });
  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

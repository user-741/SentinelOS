// End-to-end test of the SentinelOS Relay against the running desktop app and a local relay
// (cd relay && npx wrangler dev). A PC away from the console's network checks in, collects and runs a
// command and shares its screen, all through the relay, with TLS pinned to the console inside it.
// The Windows agent's own C# tunnel code is used where mono is available.
// Usage: EMAIL=<admin> PASSWORD=<pw> node tests/e2e/relay-e2e.mjs
import https from "node:https";
import http from "node:http";
import tls from "node:tls";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync, execFile } from "node:child_process";
import net from "node:net";
import WebSocket, { createWebSocketStream } from "ws";

const CONSOLE = process.env.CONSOLE ?? "http://127.0.0.1:47310";
const GATEWAY = process.env.GATEWAY ?? "https://127.0.0.1:47320";
const RELAY = process.env.RELAY ?? "http://127.0.0.1:8787";
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const results = [];
let cookie = "";
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(method, p, body) {
  const r = await fetch(CONSOLE + p, { method, headers: { "content-type": "application/json", cookie, origin: CONSOLE }, body: body ? JSON.stringify(body) : undefined, redirect: "manual" });
  const sc = r.headers.get("set-cookie");
  if (sc && sc.startsWith("sentinel_session=")) cookie = sc.split(";")[0];
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}
function direct(method, p, body, credential) {
  return new Promise((resolve, reject) => {
    const u = new URL(GATEWAY + p);
    const data = body === undefined ? undefined : JSON.stringify(body);
    const r = https.request({ host: u.hostname, port: u.port, path: u.pathname, method, agent: false, rejectUnauthorized: false, headers: { "content-type": "application/json", ...(credential ? { authorization: `Bearer ${credential}` } : {}), ...(data ? { "content-length": Buffer.byteLength(data) } : {}) } }, (res) => {
      let buf = "";
      res.on("data", (c) => (buf += c));
      res.on("end", () => { let json = null; try { json = JSON.parse(buf); } catch {} resolve({ status: res.statusCode, json, text: buf, cert: res.socket.getPeerX509Certificate?.() }); });
    });
    r.on("error", reject);
    if (data) r.write(data);
    r.end();
  });
}
// TLS to the console inside a WebSocket to the relay, refusing any certificate but the pinned one.
async function tunnel(relayUrl, pin) {
  const ws = new WebSocket(relayUrl);
  await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); ws.once("unexpected-response", (_q, res) => reject(new Error(`HTTP ${res.statusCode}`))); });
  const sock = tls.connect({ socket: createWebSocketStream(ws), servername: "sentinelos-console", rejectUnauthorized: false });
  await new Promise((resolve, reject) => { sock.once("secureConnect", resolve); sock.once("error", reject); });
  const fp = crypto.createHash("sha256").update(sock.getPeerX509Certificate().raw).digest("hex").toUpperCase();
  if (fp !== pin) { sock.destroy(); throw new Error("certificate doesn't match the pin"); }
  return sock;
}
async function viaRelay(relayUrl, pin, method, p, body, credential) {
  const sock = await tunnel(relayUrl, pin);
  const data = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const r = http.request({ method, path: p, createConnection: () => sock, headers: { host: "sentinelos-console", "content-type": "application/json", ...(credential ? { authorization: `Bearer ${credential}` } : {}), ...(data ? { "content-length": Buffer.byteLength(data) } : {}) } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => { const buf = Buffer.concat(chunks); let json = null; try { json = JSON.parse(buf.toString()); } catch {} sock.destroy(); resolve({ status: res.statusCode, json, buf }); });
    });
    r.on("error", reject);
    if (data) r.write(data);
    r.end();
  });
}
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(100); } return fn(); };

// The Windows agent's C# tunnel, compiled with mono, as a small command-line client.
const HARNESS = String.raw`
using System; using System.Text; using System.Collections.Generic;
class P { static int Main(string[] a) {
  string relay = a[1], pin = a[2];
  if (a[0] == "request") {
    var h = new List<string> { "Content-Type: application/json", "User-Agent: SentinelOS-Agent/0.8.2" };
    if (a[5] != "") h.Add("Authorization: Bearer " + a[5]);
    object[] r = SentinelOS.Tunnel.Request(relay, pin, a[3], a[4], h.ToArray(), a.Length > 6 ? Encoding.UTF8.GetBytes(a[6]) : null, 40000);
    Console.WriteLine(r[0]); Console.Write(Encoding.UTF8.GetString((byte[])r[1])); return 0;
  }
  if (a[0] == "forward") { Console.WriteLine(SentinelForward.Run(a[4], relay, a[3], pin, int.Parse(a[5]), 1)); return 0; }
  var ws = new SentinelOS.WsStream(SentinelOS.Tunnel.Open(relay, pin, 20000, 0), "sentinelos-console", "/remote/agent", new[] { "Authorization: Bearer " + a[3] });
  byte[] hello = Encoding.UTF8.GetBytes("{\"t\":\"hello\",\"w\":1920,\"h\":1080,\"user\":\"sam\"}");
  ws.SendFrame(1, hello, 0, hello.Length);
  byte[] frame = new byte[50000]; for (int i = 0; i < frame.Length; i++) frame[i] = (byte)(i % 251);
  ws.SendFrame(2, frame, 0, frame.Length);
  while (true) { byte[] m = ws.ReadMessage(); if (m == null) { Console.WriteLine("CLOSED"); return 1; } string t = Encoding.UTF8.GetString(m); if (ws.LastOpcode == 1 && t.Contains("\"t\":\"m\"")) { Console.WriteLine(t); ws.Dispose(); return 0; } }
}}`;
let mono = null;
function buildHarness() {
  if (!fs.existsSync("/usr/bin/mcs")) return;
  const ts = fs.readFileSync(path.join(ROOT, "prisma", "relay-tunnel.ts"), "utf8");
  const fw = fs.readFileSync(path.join(ROOT, "prisma", "remote-forward.ts"), "utf8");
  // The forwarder first: its using lines must come before the tunnel's namespace.
  const cs = fw.slice(fw.indexOf("String.raw`") + 11, fw.indexOf("`;\n\nexport const REMOTE_FORWARD_CS")) + "\n" + ts.slice(ts.indexOf("String.raw`") + 11, ts.lastIndexOf("`;"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "relay-e2e-"));
  fs.writeFileSync(path.join(dir, "t.cs"), cs);
  fs.writeFileSync(path.join(dir, "p.cs"), HARNESS);
  execFileSync("mcs", ["-langversion:5", `-out:${dir}/p.exe`, `${dir}/t.cs`, `${dir}/p.cs`]);
  mono = path.join(dir, "p.exe");
}
const runMono = (args, timeout = 60000) => new Promise((resolve) => execFile("mono", [mono, ...args], { timeout, encoding: "utf8" }, (err, stdout) => resolve({ ok: !err, out: stdout ?? "" })));

const host = "AWAY-PC-" + Math.floor(Math.random() * 9000 + 1000);
const facts = { hostname: host, osName: "Windows 11 Pro", osVersion: "24H2", osBuild: "26100.2605", cpuCores: 8, totalRamBytes: 17179869184, uptimeSec: 3600, platform: "windows" };
const metrics = { cpuPercent: 7, memoryPercent: 41, diskPercent: 50, processCount: 140 };

async function main() {
  const up = await fetch(RELAY + "/").then((r) => r.text()).catch(() => "");
  check("a local relay is running", up.includes("SentinelOS relay"), RELAY);
  check("administrator signs in", (await req("POST", "/api/auth/login", { email: process.env.EMAIL, password: process.env.PASSWORD })).status === 200);

  check("a relay address that isn't https is refused", (await req("PUT", "/api/settings/relay", { url: "http://relay.example.com" })).status === 400);
  check("setting the relay works", (await req("PUT", "/api/settings/relay", { url: RELAY + "/" })).json?.url === RELAY);
  const st = await until(async () => { const r = (await req("GET", "/api/settings/relay")).json; return r?.status?.state === "connected" ? r : null; }, 20000);
  check("the console connects to the relay within seconds", !!st, JSON.stringify(st?.status ?? (await req("GET", "/api/settings/relay")).json));
  check("Settings shows it connected", (await req("GET", "/settings")).text.includes("Reach PCs on any network"));

  // A Windows PC enrolled at the office.
  const tok = /-Token '(set_[^']+)'/.exec((await req("POST", "/api/enrollment-tokens", { maxUses: 1 })).json.command)[1];
  const enrolled = await direct("POST", "/api/agent/enroll", { token: tok, agentId: crypto.randomUUID(), agentVersion: "0.8.2", facts });
  const cred = enrolled.json?.credential;
  const pin = crypto.createHash("sha256").update(enrolled.cert.raw).digest("hex").toUpperCase();
  const first = await direct("POST", "/api/agent/checkin", { agentVersion: "0.8.2", facts, metrics }, cred);
  const relayUrl = first.json?.relay;
  check("check-in tells the PC the relay address", /^ws:\/\/127\.0\.0\.1:8787\/agent\/[0-9a-f]{32}$/.test(relayUrl ?? ""), relayUrl);
  const dev = (await req("GET", `/api/devices?q=${host}`)).json.rows[0];

  // The PC leaves the office: everything now goes through the relay.
  const t0 = Date.now();
  const away = await viaRelay(relayUrl, pin, "POST", "/api/agent/checkin", { agentVersion: "0.8.2", facts: { ...facts, uptimeSec: 7200 }, metrics }, cred);
  check("the PC checks in through the relay", away.status === 200 && away.json?.listen === true, `HTTP ${away.status} in ${Date.now() - t0} ms`);
  check("only agent endpoints are reachable through the relay", (await viaRelay(relayUrl, pin, "GET", "/api/devices")).status === 404 && (await viaRelay(relayUrl, pin, "GET", "/settings")).status === 404);
  const script = await viaRelay(relayUrl, pin, "GET", "/agent/agent.ps1");
  const local = fs.readFileSync(path.join(ROOT, "public", "agent", "agent.ps1"));
  check("signed agent updates download through the relay", script.status === 200 && script.buf.equals(local), `${script.buf.length} bytes`);
  await tunnel(relayUrl, "A".repeat(64)).then(() => check("a different certificate is refused inside the relay", false)).catch((e) => check("a different certificate is refused inside the relay", /pin/.test(e.message)));

  buildHarness();
  if (mono) {
    const r = await runMono(["request", relayUrl, pin, "POST", "/api/agent/checkin", cred, JSON.stringify({ agentVersion: "0.8.2", facts, metrics })]);
    check("the Windows agent's own tunnel code checks in through the relay", r.ok && r.out.startsWith("200"), r.out.slice(0, 80));
    const wrong = await runMono(["request", relayUrl, "B".repeat(64), "POST", "/api/agent/checkin", cred, "{}"]);
    check("and refuses a console certificate that doesn't match its pin", !wrong.ok);
    // A command queued while the PC waits through the relay reaches it within seconds.
    const waiting = runMono(["request", relayUrl, pin, "POST", "/api/agent/wait", cred, JSON.stringify({ seconds: 20 })]);
    await sleep(1500);
    const tq = Date.now();
    await req("POST", `/api/devices/${dev.id}/commands`, { templateKey: "get-computer-info", parameters: {}, confirm: true });
    const w = await waiting;
    const body = JSON.parse(w.out.split("\n").slice(1).join("\n") || "{}");
    check("a command reaches a PC waiting through the relay within seconds", w.ok && body.pendingJobs >= 1 && Date.now() - tq < 6000, `${Date.now() - tq} ms`);
  } else {
    check("mono is installed for the C# tunnel checks", false, "install mono-complete");
  }
  const jobs = await viaRelay(relayUrl, pin, "POST", "/api/agent/jobs", {}, cred);
  check("the PC collects its command through the relay", (jobs.json?.jobs ?? []).some((j) => j.name?.length > 0));
  const seen = (await req("GET", `/api/devices?q=${host}`)).json.rows[0];
  check("the PC shows as online", seen?.status === "ONLINE" || seen?.status === "WARNING", seen?.status);

  // Someone else tries to take over the console's relay address.
  const id = relayUrl.split("/").pop();
  const impostor = new WebSocket(`${RELAY.replace("http", "ws")}/console/${id}`);
  impostor.on("message", (m) => { const x = JSON.parse(String(m)); if (x.t === "challenge") { const { publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }); impostor.send(JSON.stringify({ t: "auth", spki: publicKey.export({ type: "spki", format: "der" }).toString("base64"), sig: crypto.randomBytes(256).toString("base64") })); } });
  const code = await new Promise((r) => impostor.on("close", (c) => r(c)));
  check("another computer can't take over the console's relay address", code === 1008, `closed ${code}`);
  check("and PCs still reach the real console", (await viaRelay(relayUrl, pin, "POST", "/api/agent/checkin", { agentVersion: "0.8.2", facts, metrics }, cred)).status === 200);

  // Remote control of a PC that's away.
  if (mono) {
    const start = await req("POST", `/api/devices/${dev.id}/remote-control`, { reason: "Helping on the road" });
    const v = new WebSocket(start.json.viewerUrl, { origin: CONSOLE.replace("127.0.0.1", "localhost") });
    v.inbox = [];
    v.on("message", (data, binary) => v.inbox.push(binary ? { binary: Buffer.from(data) } : JSON.parse(data.toString())));
    await new Promise((r) => v.once("open", r));
    const job = ((await viaRelay(relayUrl, pin, "POST", "/api/agent/jobs", {}, cred)).json?.jobs ?? []).find((j) => j.name === "Remote control session");
    check("the remote control command passes the relay to the helper", !!job && job.script.includes("$cfg.relay") && job.script.includes("[string]$s.relay"));
    const pcSide = runMono(["remote", relayUrl, pin, job.parameters.Token]);
    const frame = Buffer.from(Array.from({ length: 50000 }, (_, i) => i % 251));
    const got = await until(() => v.inbox.find((m) => m.binary), 15000);
    check("the technician sees the away PC's screen through the relay, byte for byte", !!v.inbox.find((m) => m.t === "hello" && m.user === "sam") && !!got && got.binary.equals(frame));
    v.send(JSON.stringify({ t: "m", x: 0.5, y: 0.25 }));
    const pc = await pcSide;
    check("and controls its mouse", pc.ok && pc.out.includes('"x":0.5'), pc.out.slice(0, 80));
    v.close();
    await viaRelay(relayUrl, pin, "POST", `/api/agent/jobs/${job.id}`, { status: "SUCCEEDED", exitCode: 0, stdout: "The technician ended the session after 1 min." }, cred);
  }

  // Windows Remote Desktop to the away PC, through SentinelOS. A stand-in for the PC's Remote Desktop
  // service answers on this computer; the PC side is the real forwarder code.
  if (mono) {
    const rdpService = net.createServer((s) => s.on("data", (d) => s.write(Buffer.from(d.toString("latin1").toUpperCase(), "latin1"))));
    await new Promise((r) => rdpService.listen(0, "127.0.0.1", r));
    const rdpPort = rdpService.address().port;
    await viaRelay(relayUrl, pin, "POST", "/api/agent/checkin", { agentVersion: "0.8.2", facts, metrics, posture: { remoteDesktop: { enabled: true, nla: true, port: rdpPort } } }, cred);
    const open = await fetch(CONSOLE + `/api/devices/${dev.id}/remote`, { method: "POST", headers: { "content-type": "application/json", cookie, origin: CONSOLE }, body: JSON.stringify({ reason: "Fixing the printer driver", address: "sentinelos" }) });
    const rdp = await open.text();
    const local = /full address:s:127\.0\.0\.1:(\d+)/.exec(rdp);
    check("it gives a Remote Desktop file for a port on this computer", open.status === 200 && !!local && rdp.includes("authentication level:i:0"), `HTTP ${open.status} ${rdp.slice(0, 60)}`);
    const job = ((await viaRelay(relayUrl, pin, "POST", "/api/agent/jobs", {}, cred)).json?.jobs ?? []).find((j) => j.name === "Remote Desktop session");
    check("starting it is in the audit log, with the reason", (await req("GET", "/audit")).text.includes("through SentinelOS"));
    check("the PC gets the signed Remote Desktop command with its own pass", !!job && job.parameters?.Port === String(rdpPort) && job.parameters?.Token?.length > 40);
    check("the Remote Desktop command can't be run by hand", (await req("POST", `/api/devices/${dev.id}/commands`, { templateKey: "remote-desktop-session", parameters: { Token: "x".repeat(50) }, confirm: true })).status === 422);
    // The PC is away: no direct address, relay only.
    const pcSide = runMono(["forward", relayUrl, pin, job.parameters.Token, "", String(rdpPort)], 90000);
    const t1 = Date.now();
    const sock = net.connect(Number(local[1]), "127.0.0.1");
    const echoed = await new Promise((resolve) => { let got = ""; sock.on("data", (d) => { got += d; if (got.length >= 11) resolve(got); }); sock.on("error", () => resolve("")); sock.write("hello world"); setTimeout(() => resolve(got), 20000); });
    check("Remote Desktop Connection reaches the away PC's Remote Desktop service through the relay", echoed === "HELLO WORLD", `${echoed} in ${Date.now() - t1} ms`);
    const big = crypto.randomBytes(400_000).toString("hex").slice(0, 600_000);
    const t2 = Date.now();
    const back = await new Promise((resolve) => { let got = ""; sock.removeAllListeners("data"); sock.on("data", (d) => { got += d; if (got.length >= big.length) resolve(got); }); sock.write(big); setTimeout(() => resolve(got), 20000); });
    check("and carries a lot of data both ways", back === big.toUpperCase(), `${back.length} bytes back in ${Date.now() - t2} ms`);
    check("a second connection to the same port is refused", await new Promise((resolve) => { const s2 = net.connect(Number(local[1]), "127.0.0.1"); s2.on("error", () => resolve(true)); s2.on("close", () => resolve(true)); s2.on("data", () => resolve(false)); setTimeout(() => resolve(false), 3000); }));
    sock.end();
    const pcResult = await pcSide;
    check("closing Remote Desktop Connection ends the session on the PC", pcResult.ok && pcResult.out.includes("session ended"), pcResult.out.trim().slice(0, 80));
    const reused = await new Promise((resolve) => { const ws = new WebSocket(`${GATEWAY.replace("https", "wss")}/remote/forward`, { rejectUnauthorized: false, headers: { authorization: `Bearer ${job.parameters.Token}` } }); ws.on("unexpected-response", (_q, r) => resolve(r.statusCode)); ws.on("open", () => resolve(200)); ws.on("error", () => resolve(0)); });
    check("the PC's Remote Desktop pass can't be used again", reused === 401);
    await viaRelay(relayUrl, pin, "POST", `/api/agent/jobs/${job.id}`, { status: "SUCCEEDED", exitCode: 0, stdout: pcResult.out }, cred);
    rdpService.close();
  }

  // Turning the relay off.
  await req("PUT", "/api/settings/relay", { url: null });
  const offReply = await direct("POST", "/api/agent/checkin", { agentVersion: "0.8.2", facts, metrics }, cred);
  check("turning it off tells PCs to stop using it", offReply.json && offReply.json.relay === null);
  const gone = await until(async () => { try { await tunnel(relayUrl, pin); return false; } catch (e) { return /503/.test(e.message); } }, 15000);
  check("and the console leaves the relay", gone);

  await req("DELETE", `/api/devices/${dev.id}`, { confirmHostname: host });
  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

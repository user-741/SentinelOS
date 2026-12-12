/**
 * Relay for SentinelOS remote control. The PC's helper connects over the agent gateway's HTTPS port
 * (/remote/agent, pass in the Authorization header); the technician's viewer connects from the
 * console window to a port that only listens on this computer (/remote/viewer). Both bring a
 * one-time pass signed by the console for the same session; the relay pairs them and passes the
 * screen one way and mouse and keyboard the other. Nothing is stored.
 */
import http from "node:http";
import net from "node:net";
import { pipeline } from "node:stream";
import type https from "node:https";
import type { Duplex } from "node:stream";
import { WebSocketServer, WebSocket, createWebSocketStream, type RawData } from "ws";
import { verifyPass, SESSION_MAX_MINUTES, type RemotePass, type RemoteRole } from "../../src/lib/remote-token.ts";

type Session = { agent?: WebSocket; viewer?: WebSocket; device: string; timer: NodeJS.Timeout };
/** Remote Desktop through SentinelOS: a port on this computer for Remote Desktop Connection, paired with the PC. */
type Forward = { device: string; server: net.Server; local?: net.Socket; agent?: WebSocket; timer: NodeJS.Timeout; started: boolean };
const FORWARD_WAIT_MS = 5 * 60_000;

const MAX_FRAME = 4 * 1024 * 1024;
const MAX_INPUT = 1024;
const VIEWER_PORTS = [47311, 47312, 47313, 47314, 47315];

export async function startRemoteRelay(opts: { gateway: https.Server; secret: string; consoleOrigins: () => string[]; log: (m: string) => void }) {
  const sessions = new Map<string, Session>();
  const used = new Map<string, number>(); // pass nonce -> expiry, so each pass works once
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME, perMessageDeflate: false });

  const reject = (socket: Duplex, code: number, text: string) => {
    socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  };

  const accept = (role: "agent" | "viewer", token: string | undefined, req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    const pass = token ? verifyPass(opts.secret, token, role) : null;
    if (!pass || used.has(pass.n)) return reject(socket, 401, "Unauthorized");
    used.set(pass.n, pass.e);
    for (const [n, e] of used) if (e < Date.now()) used.delete(n);
    wss.handleUpgrade(req, socket, head, (ws) => attach(role, pass, ws));
  };

  function close(s: Session, id: string, why: string) {
    clearTimeout(s.timer);
    sessions.delete(id);
    for (const ws of [s.agent, s.viewer]) if (ws && ws.readyState === WebSocket.OPEN) ws.close(1000, why);
  }

  function attach(role: "agent" | "viewer", pass: RemotePass, ws: WebSocket) {
    let s = sessions.get(pass.s);
    if (!s) {
      s = { device: pass.d, timer: setTimeout(() => { const cur = sessions.get(pass.s); if (cur) close(cur, pass.s, "Time limit reached"); }, (SESSION_MAX_MINUTES + 2) * 60_000) };
      sessions.set(pass.s, s);
    }
    const session = s;
    if (session[role] || session.device !== pass.d) return ws.close(1008, "Already connected");
    session[role] = ws;
    opts.log(`Remote control: ${role} joined session ${pass.s.slice(0, 8)}`);
    const status = () => session.viewer?.readyState === WebSocket.OPEN && session.viewer.send(JSON.stringify({ t: "relay", state: session.agent ? "connected" : "waiting" }));
    status();

    ws.on("message", (data: RawData, binary: boolean) => {
      const other = role === "agent" ? session.viewer : session.agent;
      if (!other || other.readyState !== WebSocket.OPEN) return;
      if (role === "viewer") {
        // Only small text messages (mouse, keyboard, acknowledgements) go to the PC.
        const len = Array.isArray(data) ? data.reduce((n, b) => n + b.length, 0) : (data as Buffer).byteLength;
        if (binary || len > MAX_INPUT) return;
        other.send(data, { binary: false });
      } else {
        // Drop frames rather than queue them if the technician's connection can't keep up.
        if (binary && other.bufferedAmount > 8 * MAX_FRAME) return;
        other.send(data, { binary });
      }
    });
    ws.on("close", () => {
      opts.log(`Remote control: ${role} left session ${pass.s.slice(0, 8)}`);
      close(session, pass.s, role === "agent" ? "The PC ended the session" : "The technician ended the session");
    });
    ws.on("error", () => ws.terminate());
  }

  // Remote Desktop through SentinelOS. Remote Desktop Connection on this computer connects to a port that
  // only listens here; the PC connects to /remote/forward over the pinned gateway (or the relay) and
  // passes the bytes to its own Remote Desktop service. Windows sign-in still happens as usual.
  const forwards = new Map<string, Forward>();
  const endForward = (id: string, why: string) => {
    const f = forwards.get(id);
    if (!f) return;
    forwards.delete(id);
    clearTimeout(f.timer);
    f.server.close();
    f.local?.destroy();
    if (f.agent && f.agent.readyState === WebSocket.OPEN) f.agent.close(1000, why);
    opts.log(`Remote Desktop: session ${id.slice(0, 8)} ended (${why})`);
  };
  const startPipe = (id: string) => {
    const f = forwards.get(id);
    if (!f || f.started || !f.local || !f.agent) return;
    f.started = true;
    const tunnel = createWebSocketStream(f.agent, { allowHalfOpen: false });
    f.local.resume();
    pipeline(f.local, tunnel, f.local, () => endForward(id, "closed"));
  };
  async function openForward(token: string): Promise<number> {
    const pass = verifyPass(opts.secret, token, "fwd-local");
    if (!pass || used.has(pass.n) || forwards.has(pass.s)) throw new Error("Unauthorized");
    used.set(pass.n, pass.e);
    const server = net.createServer({ pauseOnConnect: true }, (sock) => {
      const f = forwards.get(pass.s);
      // One connection per session: the first one gets the PC, anything after it is refused.
      if (!f || f.local) return sock.destroy();
      f.local = sock;
      server.close();
      sock.on("error", () => endForward(pass.s, "local error"));
      clearTimeout(f.timer);
      f.timer = setTimeout(() => endForward(pass.s, "Time limit reached"), SESSION_MAX_MINUTES * 60_000);
      startPipe(pass.s);
      // If the PC doesn't join in time, give up so Remote Desktop Connection shows an error.
      setTimeout(() => { const cur = forwards.get(pass.s); if (cur && !cur.started) endForward(pass.s, "The PC didn't connect"); }, 90_000).unref();
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", () => resolve()); });
    forwards.set(pass.s, { device: pass.d, server, started: false, timer: setTimeout(() => endForward(pass.s, "Not used in time"), FORWARD_WAIT_MS) });
    opts.log(`Remote Desktop: session ${pass.s.slice(0, 8)} waiting on port ${(server.address() as net.AddressInfo).port}`);
    return (server.address() as net.AddressInfo).port;
  }
  const acceptForward = (token: string | undefined, req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    const pass = token ? verifyPass(opts.secret, token, "fwd-agent") : null;
    const f = pass ? forwards.get(pass.s) : undefined;
    if (!pass || !f || used.has(pass.n) || f.agent || f.device !== pass.d) return reject(socket, 401, "Unauthorized");
    used.set(pass.n, pass.e);
    wss.handleUpgrade(req, socket, head, (ws) => {
      const cur = forwards.get(pass.s);
      if (!cur) return ws.close(1000, "Session ended");
      cur.agent = ws;
      ws.on("close", () => { if (!cur.started) endForward(pass.s, "The PC left"); });
      ws.on("error", () => ws.terminate());
      opts.log(`Remote Desktop: PC joined session ${pass.s.slice(0, 8)}`);
      startPipe(pass.s);
    });
  };

  // The PC side, on the agent gateway (pinned HTTPS).
  opts.gateway.on("upgrade", (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url ?? "/", "https://gateway");
    if (url.pathname === "/remote/forward") {
      const auth = req.headers.authorization ?? "";
      return acceptForward(auth.startsWith("Bearer ") ? auth.slice(7) : undefined, req, socket, head);
    }
    if (url.pathname !== "/remote/agent") return reject(socket, 404, "Not Found");
    const auth = req.headers.authorization ?? "";
    accept("agent", auth.startsWith("Bearer ") ? auth.slice(7) : undefined, req, socket, head);
  });

  // The technician side, only on this computer, and only from the console window.
  // The console asks for a Remote Desktop port here (POST /remote/forward with the session's local pass).
  // Only the console server knows the secret that signs passes, so nothing else can open one.
  const local = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method !== "POST" || url.pathname !== "/remote/forward" || req.headers.origin) return res.writeHead(404).end();
    openForward(url.searchParams.get("token") ?? "").then(
      (port) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ port })),
      () => res.writeHead(401).end()
    );
  });
  local.on("upgrade", (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/remote/viewer") return reject(socket, 404, "Not Found");
    if (!opts.consoleOrigins().includes(req.headers.origin ?? "")) return reject(socket, 403, "Forbidden");
    accept("viewer", url.searchParams.get("token") ?? undefined, req, socket, head);
  });
  let port = 0;
  for (const p of VIEWER_PORTS) {
    try {
      await new Promise<void>((resolve, reject) => {
        local.once("error", reject);
        local.listen(p, "127.0.0.1", () => resolve());
      });
      port = p;
      break;
    } catch {
      local.removeAllListeners("error");
    }
  }
  if (!port) throw new Error("No free port for remote control on this computer.");
  opts.log(`Remote control relay ready (viewer port ${port})`);
  return {
    viewerPort: port,
    stop: () => {
      for (const [id, s] of sessions) close(s, id, "SentinelOS is closing");
      for (const id of [...forwards.keys()]) endForward(id, "SentinelOS is closing");
      wss.close();
      local.close();
    },
  };
}

/**
 * Relay for SentinelOS remote control. The PC's helper connects over the agent gateway's HTTPS port
 * (/remote/agent, pass in the Authorization header); the technician's viewer connects from the
 * console window to a port that only listens on this computer (/remote/viewer). Both bring a
 * one-time pass signed by the console for the same session; the relay pairs them and passes the
 * screen one way and mouse and keyboard the other. Nothing is stored.
 */
import http from "node:http";
import type https from "node:https";
import type { Duplex } from "node:stream";
import { WebSocketServer, WebSocket, type RawData } from "ws";
import { verifyPass, SESSION_MAX_MINUTES, type RemotePass, type RemoteRole } from "../../src/lib/remote-token.ts";

type Session = { agent?: WebSocket; viewer?: WebSocket; device: string; timer: NodeJS.Timeout };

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

  const accept = (role: RemoteRole, token: string | undefined, req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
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

  function attach(role: RemoteRole, pass: RemotePass, ws: WebSocket) {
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

  // The PC side, on the agent gateway (pinned HTTPS).
  opts.gateway.on("upgrade", (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url ?? "/", "https://gateway");
    if (url.pathname !== "/remote/agent") return reject(socket, 404, "Not Found");
    const auth = req.headers.authorization ?? "";
    accept("agent", auth.startsWith("Bearer ") ? auth.slice(7) : undefined, req, socket, head);
  });

  // The technician side, only on this computer, and only from the console window.
  const local = http.createServer((_req, res) => res.writeHead(404).end());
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
      wss.close();
      local.close();
    },
  };
}

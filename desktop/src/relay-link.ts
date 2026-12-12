/**
 * Connects this console to a SentinelOS Relay, so PCs can reach it from any network.
 *
 * The console connects out to the relay and signs in by signing a challenge with the agent gateway's
 * private key. The relay address is derived from that key (see relayIdOf), so no other computer can
 * take it. Each PC that connects through the relay gets its own tunnel, which is handed to the agent
 * gateway exactly like a network connection: the PC then runs its usual TLS connection, pinned to
 * this console's certificate, inside the tunnel. The relay only ever carries encrypted bytes.
 */
import { createHash } from "node:crypto";
import type https from "node:https";
import { Duplex } from "node:stream";
import { WebSocket, type RawData } from "ws";
import { markRelayPeer } from "./gateway.ts";
export { agentRelayUrl, normaliseRelayUrl } from "../../src/lib/relay-url.ts";

const OPEN = 1;
const DATA = 2;
const CLOSE = 3;
const CHUNK = 64 * 1024;
const MAX_TUNNELS = 300;

export type RelayState = { state: "off" | "connecting" | "connected" | "error"; url: string; id: string; error?: string; since: string; tunnels: number };

/** The relay address of a console: the first 128 bits of the SHA-256 of its gateway public key. */
export function relayIdOf(spki: Buffer) {
  return createHash("sha256").update(spki).digest("hex").slice(0, 32);
}

function frame(type: number, stream: number, payload?: Buffer) {
  const head = Buffer.alloc(5);
  head[0] = type;
  head.writeUInt32BE(stream, 1);
  return payload ? Buffer.concat([head, payload]) : head;
}

export function startRelayLink(opts: {
  gateway: https.Server;
  spki: Buffer;
  sign: (data: Buffer) => Buffer;
  /** The relay address set in the console, or null when it's off. Read again every few seconds. */
  getUrl: () => Promise<string | null>;
  onState: (s: RelayState) => void;
  log: (m: string) => void;
}) {
  const id = relayIdOf(opts.spki);
  const tunnels = new Map<number, Duplex>();
  let ws: WebSocket | null = null;
  let url: string | null = null;
  let stopped = false;
  let retryMs = 2000;
  let retryTimer: NodeJS.Timeout | null = null;
  let pingTimer: NodeJS.Timeout | null = null;
  let lastPong = Date.now();
  let state: RelayState = { state: "off", url: "", id, since: new Date().toISOString(), tunnels: 0 };

  const report = (s: Partial<RelayState>) => {
    const changed = s.state !== undefined && s.state !== state.state;
    state = { ...state, ...s, ...(changed ? { since: new Date().toISOString() } : {}), tunnels: tunnels.size };
    opts.onState(state);
  };

  function closeTunnels() {
    for (const t of tunnels.values()) t.destroy();
    tunnels.clear();
  }

  function openTunnel(stream: number, info: Buffer) {
    if (!ws || tunnels.size >= MAX_TUNNELS) return ws?.send(frame(CLOSE, stream));
    let ip = "";
    try {
      ip = String((JSON.parse(info.toString("utf8")) as { ip?: string }).ip ?? "").slice(0, 64);
    } catch {
      /* no address given */
    }
    const link = ws;
    const tunnel = new Duplex({
      read() {},
      write(chunk: Buffer, _enc, done) {
        if (link.readyState !== WebSocket.OPEN) return done(new Error("Relay connection closed"));
        for (let i = 0; i < chunk.length; i += CHUNK) link.send(frame(DATA, stream, chunk.subarray(i, i + CHUNK)));
        done();
      },
      final(done) {
        if (link.readyState === WebSocket.OPEN) link.send(frame(CLOSE, stream));
        done();
      },
      destroy(err, done) {
        if (tunnels.get(stream) === tunnel) {
          tunnels.delete(stream);
          if (link.readyState === WebSocket.OPEN) link.send(frame(CLOSE, stream));
        }
        done(err);
      },
    });
    // The HTTP server sets these on network sockets; a tunnel has nothing to configure.
    Object.assign(tunnel, { setTimeout: () => tunnel, setNoDelay: () => tunnel, setKeepAlive: () => tunnel, remoteAddress: ip, remotePort: 0 });
    tunnel.on("error", () => {});
    markRelayPeer(tunnel, ip);
    tunnels.set(stream, tunnel);
    opts.gateway.emit("connection", tunnel);
  }

  function onMessage(data: RawData, isBinary: boolean) {
    const buf = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
    if (!isBinary) {
      const text = buf.toString("utf8");
      if (text === "pong") {
        lastPong = Date.now();
        return;
      }
      let msg: { t?: string; nonce?: string; id?: string };
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      if (msg.t === "challenge" && typeof msg.nonce === "string" && /^[0-9a-f]{64}$/.test(msg.nonce)) {
        const sig = opts.sign(Buffer.from(`sentinelos-relay|${id}|${msg.nonce}`, "utf8"));
        ws?.send(JSON.stringify({ t: "auth", spki: opts.spki.toString("base64"), sig: sig.toString("base64") }));
      } else if (msg.t === "ready") {
        retryMs = 2000;
        lastPong = Date.now();
        report({ state: "connected", error: undefined });
        opts.log(`Connected to the relay ${url}`);
      }
      return;
    }
    if (buf.length < 5) return;
    const type = buf[0];
    const stream = buf.readUInt32BE(1);
    const payload = buf.subarray(5);
    if (type === OPEN) openTunnel(stream, payload);
    else if (type === DATA) tunnels.get(stream)?.push(payload);
    else if (type === CLOSE) {
      const t = tunnels.get(stream);
      if (t) {
        tunnels.delete(stream);
        t.push(null);
        setTimeout(() => t.destroy(), 5000).unref();
      }
    }
    report({});
  }

  function disconnect() {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = null;
    const old = ws;
    ws = null;
    old?.removeAllListeners();
    old?.on("error", () => {});
    old?.terminate();
    closeTunnels();
  }

  function scheduleRetry() {
    if (stopped || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect();
    }, retryMs);
    retryMs = Math.min(retryMs * 2, 60_000);
  }

  async function connect() {
    if (stopped) return;
    disconnect();
    if (!url) return report({ state: "off", url: "", error: undefined });
    report({ state: "connecting", url });
    const target = `${url.replace(/^http/, "ws")}/console/${id}`;
    const socket = new WebSocket(target, { perMessageDeflate: false, maxPayload: 2 * 1024 * 1024, handshakeTimeout: 15_000 });
    ws = socket;
    socket.on("message", onMessage);
    socket.on("close", (code, reason) => {
      if (ws !== socket) return;
      const why = reason.toString() || `closed (${code})`;
      report({ state: "error", error: code === 1008 ? "The relay refused this console" : why });
      opts.log(`Relay connection ended: ${why}`);
      disconnect();
      scheduleRetry();
    });
    socket.on("error", (e) => {
      if (ws !== socket) return;
      report({ state: "error", error: e.message });
    });
    socket.on("unexpected-response", (_req, res) => {
      if (ws !== socket) return;
      report({ state: "error", error: `The relay answered ${res.statusCode}` });
      disconnect();
      scheduleRetry();
    });
    socket.on("open", () => {
      pingTimer = setInterval(() => {
        if (socket.readyState !== WebSocket.OPEN) return;
        if (Date.now() - lastPong > 75_000) {
          opts.log("Relay stopped answering, reconnecting");
          socket.terminate();
          return;
        }
        socket.send("ping");
      }, 25_000);
    });
  }

  // Follows the setting: connects, reconnects to a new address, or disconnects when it's turned off.
  const watch = async () => {
    if (stopped) return;
    try {
      const want = await opts.getUrl();
      if (want !== url) {
        url = want;
        retryMs = 2000;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        await connect();
      }
    } catch (e) {
      opts.log(`Couldn't read the relay setting: ${String(e)}`);
    }
  };
  const watcher = setInterval(() => void watch(), 5000);
  void watch();

  return {
    id,
    state: () => state,
    stop() {
      stopped = true;
      clearInterval(watcher);
      if (retryTimer) clearTimeout(retryTimer);
      disconnect();
    },
  };
}

/**
 * SentinelOS Relay.
 *
 * Lets agents reach a SentinelOS console from any network (a hotel, 4G, a customer's office) without
 * opening ports or installing a VPN. The console and the agents both connect out to the relay, and the
 * relay passes bytes between them.
 *
 * The relay never sees anything readable: agents run the same TLS connection, pinned to the console's
 * own certificate, inside the tunnel. The relay can't read, change or fake requests or replies, and it
 * stores nothing. A console proves it owns its address by signing a challenge with its gateway key;
 * the address is derived from that key, so nobody else can claim it.
 *
 * Messages between the relay and the console:
 *   text   {"t":"challenge","nonce"} / {"t":"auth","spki","sig"} / {"t":"ready"} / "ping" -> "pong"
 *   binary [type u8][stream u32 big-endian][payload]   1 = OPEN (payload: JSON {ip}), 2 = DATA, 3 = CLOSE
 */

export interface Env {
  HUB: DurableObjectNamespace;
}

const ID = /^[0-9a-f]{32}$/;
const OPEN = 1;
const DATA = 2;
const CLOSE = 3;
const MAX_STREAMS = 300;
const AUTH_PREFIX = "sentinelos-relay";

type Attachment = { role: "console"; authed: boolean; nonce: string; id: string } | { role: "agent"; stream: number };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const m = /^\/(console|agent)\/([0-9a-f]+)$/.exec(url.pathname);
    if (!m) {
      if (url.pathname === "/") return new Response("SentinelOS relay. It only passes encrypted traffic between SentinelOS agents and their console.\n", { headers: { "content-type": "text/plain" } });
      return new Response("Not found\n", { status: 404 });
    }
    if (!ID.test(m[2])) return new Response("Not found\n", { status: 404 });
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket\n", { status: 426 });
    const hub = env.HUB.get(env.HUB.idFromName(m[2]));
    return hub.fetch(request);
  },
};

function frame(type: number, stream: number, payload?: ArrayBuffer | Uint8Array) {
  const body = payload ? new Uint8Array(payload) : new Uint8Array(0);
  const out = new Uint8Array(5 + body.length);
  out[0] = type;
  new DataView(out.buffer).setUint32(1, stream);
  out.set(body, 5);
  return out;
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export class Hub implements DurableObject {
  constructor(private ctx: DurableObjectState) {
    // Keep-alives from the console are answered without waking the relay.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private id(request: Request) {
    return new URL(request.url).pathname.split("/")[2];
  }

  private console(): WebSocket | null {
    for (const ws of this.ctx.getWebSockets("console")) {
      const a = ws.deserializeAttachment() as Attachment;
      if (a?.role === "console" && a.authed) return ws;
    }
    return null;
  }

  async fetch(request: Request): Promise<Response> {
    const kind = new URL(request.url).pathname.split("/")[1];
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    if (kind === "console") {
      const nonce = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
      this.ctx.acceptWebSocket(server, ["console"]);
      server.serializeAttachment({ role: "console", authed: false, nonce, id: this.id(request) } satisfies Attachment);
      server.send(JSON.stringify({ t: "challenge", nonce, id: this.id(request) }));
      return new Response(null, { status: 101, webSocket: client });
    }

    const consoleWs = this.console();
    if (!consoleWs) return new Response("The console isn't connected to the relay right now\n", { status: 503 });
    if (this.ctx.getWebSockets("agent").length >= MAX_STREAMS) return new Response("Too many connections\n", { status: 503 });
    let stream = 0;
    do stream = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
    while (this.ctx.getWebSockets(`s${stream}`).length);
    this.ctx.acceptWebSocket(server, ["agent", `s${stream}`]);
    server.serializeAttachment({ role: "agent", stream } satisfies Attachment);
    const ip = request.headers.get("cf-connecting-ip") ?? "";
    consoleWs.send(frame(OPEN, stream, new TextEncoder().encode(JSON.stringify({ ip }))));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const a = ws.deserializeAttachment() as Attachment;
    if (!a) return ws.close(1008, "Unknown connection");

    if (a.role === "agent") {
      if (typeof message === "string") return ws.close(1003, "Binary only");
      const c = this.console();
      if (!c) return ws.close(1011, "Console went away");
      c.send(frame(DATA, a.stream, message));
      return;
    }

    if (!a.authed) {
      if (typeof message !== "string") return ws.close(1008, "Sign in first");
      try {
        const { t, spki, sig } = JSON.parse(message) as { t: string; spki: string; sig: string };
        if (t !== "auth") throw new Error("expected auth");
        const id = a.id;
        const der = fromB64(spki);
        if (hex(await crypto.subtle.digest("SHA-256", der)).slice(0, 32) !== id) throw new Error("key doesn't match this address");
        const key = await crypto.subtle.importKey("spki", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
        const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, fromB64(sig), new TextEncoder().encode(`${AUTH_PREFIX}|${id}|${a.nonce}`));
        if (!ok) throw new Error("bad signature");
      } catch {
        return ws.close(1008, "Sign-in refused");
      }
      // One console per address: a newer connection from the same console replaces the old one.
      const old = this.console();
      if (old) old.close(1012, "Replaced by a newer connection");
      ws.serializeAttachment({ ...a, authed: true } satisfies Attachment);
      ws.send(JSON.stringify({ t: "ready" }));
      return;
    }

    if (typeof message === "string") return; // nothing else is expected as text
    const view = new DataView(message);
    if (message.byteLength < 5) return;
    const type = view.getUint8(0);
    const stream = view.getUint32(1);
    const agent = this.ctx.getWebSockets(`s${stream}`)[0];
    if (!agent) {
      if (type === DATA) ws.send(frame(CLOSE, stream));
      return;
    }
    if (type === DATA) agent.send(message.slice(5));
    else if (type === CLOSE) agent.close(1000, "Closed by the console");
  }

  async webSocketClose(ws: WebSocket, code: number) {
    const a = ws.deserializeAttachment() as Attachment;
    if (a?.role === "agent") {
      this.console()?.send(frame(CLOSE, a.stream));
    } else if (a?.role === "console" && a.authed && !this.console()) {
      for (const s of this.ctx.getWebSockets("agent")) s.close(1011, "Console went away");
    }
    try {
      ws.close(code === 1005 ? 1000 : code, "Closed");
    } catch {
      /* already closed */
    }
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws, 1011);
  }
}

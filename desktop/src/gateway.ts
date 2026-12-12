/**
 * Agent gateway: the only part of SentinelOS reachable from the network.
 *
 * - HTTPS on 0.0.0.0:47320 with a self-signed certificate generated on first run. Agents pin
 *   its SHA-256 fingerprint (built into every install command), so no CA is needed and nothing
 *   else can impersonate the console.
 * - Forwards ONLY the agent endpoints and agent scripts to the local console. The console
 *   itself (sign-in, dashboards) stays bound to 127.0.0.1 and is never exposed.
 */
import { createHash, createPrivateKey, sign as rsaSign, X509Certificate } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import selfsigned from "selfsigned";

export const GATEWAY_PORT = 47320;

/** Connections that came through the relay carry the PC's public address, which the relay passes on. */
const relayIps = new WeakMap<object, string>();
export function markRelayPeer(stream: object, ip: string) {
  if (ip) relayIps.set(stream, ip);
}
function relayPeer(socket: object): string | undefined {
  // TLS over a stream that isn't a network socket: Node keeps that stream at _handle._parentWrap.stream.
  const inner = (socket as { _handle?: { _parentWrap?: { stream?: object } } })._handle?._parentWrap?.stream;
  return relayIps.get(socket) ?? (inner ? relayIps.get(inner) : undefined);
}
const ALLOWED = [/^\/api\/agent\/(enroll|enroll-check|checkin|goodbye|wait|jobs|shell-jobs)$/, /^\/api\/agent\/jobs\/[a-z0-9]{20,40}$/, /^\/agent\/(agent|install|uninstall)\.(ps1|sh)(\.sig)?$/, /^\/agent\/(commands\.json|release-key\.pem)(\.sig)?$/];
const MAX_BODY = 4 * 1024 * 1024;

export type GatewayInfo = {
  urls: string[];
  fingerprint: string;
  pubkey: string;
  server: https.Server;
  /** The gateway's public key (SPKI, DER) and a signer for its private key, used to sign in to a relay. */
  spki: Buffer;
  sign: (data: Buffer) => Buffer;
  stop: () => Promise<void>;
};

async function loadOrCreateCert(dir: string, encrypt: (s: string) => Buffer, decrypt: (b: Buffer) => string) {
  fs.mkdirSync(dir, { recursive: true });
  const certFile = path.join(dir, "gateway-cert.pem");
  const keyFile = path.join(dir, "gateway-key.bin");
  if (fs.existsSync(certFile) && fs.existsSync(keyFile)) {
    const cert = fs.readFileSync(certFile, "utf8");
    const x = new X509Certificate(cert);
    if (new Date(x.validTo).getTime() > Date.now() + 30 * 86_400_000) return { cert, key: decrypt(fs.readFileSync(keyFile)) };
  }
  const attrs = [{ name: "commonName", value: `SentinelOS console (${os.hostname()})` }, { name: "organizationName", value: "SentinelOS" }];
  const pems = await selfsigned.generate(attrs, { keySize: 2048, algorithm: "sha256", notAfterDate: new Date(Date.now() + 3650 * 86_400_000) });
  fs.writeFileSync(certFile, pems.cert);
  fs.writeFileSync(keyFile, encrypt(pems.private), { mode: 0o600 });
  return { cert: pems.cert, key: pems.private };
}

/** Base64 SHA-256 of the public key, the form curl's --pinnedpubkey uses (Mac and Linux agents). */
export function pubkeyPinOf(certPem: string) {
  const spki = new X509Certificate(certPem).publicKey.export({ type: "spki", format: "der" });
  return createHash("sha256").update(spki).digest("base64");
}

export function fingerprintOf(certPem: string) {
  const der = new X509Certificate(certPem).raw;
  return createHash("sha256").update(der).digest("hex").toUpperCase();
}

/** Addresses other computers can use: the computer name first (survives IP changes), then IPv4s. */
export function reachableUrls(port = GATEWAY_PORT) {
  const urls = [`https://${os.hostname()}:${port}`];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (/vethernet|wsl|virtualbox|vmware|hyper-v|loopback|docker/i.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family !== "IPv4" || a.internal || a.address.startsWith("169.254.")) continue;
      urls.push(`https://${a.address}:${port}`);
    }
  }
  return [...new Set(urls)];
}

export async function startGateway(opts: {
  dataDir: string;
  consolePort: number;
  encrypt: (s: string) => Buffer;
  decrypt: (b: Buffer) => string;
  log: (m: string) => void;
}): Promise<GatewayInfo> {
  const { cert, key } = await loadOrCreateCert(path.join(opts.dataDir, "gateway"), opts.encrypt, opts.decrypt);
  const fingerprint = fingerprintOf(cert);
  const pubkey = pubkeyPinOf(cert);

  const server = https.createServer({ cert, key, minVersion: "TLSv1.2" }, (req, res) => {
    const url = new URL(req.url ?? "/", "https://gateway");
    const ok = ALLOWED.some((r) => r.test(url.pathname)) && (req.method === "POST" || (req.method === "GET" && url.pathname.startsWith("/agent/")));
    if (!ok) {
      res.writeHead(404, { "content-type": "application/json" }).end('{"error":"Not found"}');
      return;
    }
    const len = Number(req.headers["content-length"] ?? 0);
    if (len > MAX_BODY) {
      res.writeHead(413, { "content-type": "application/json" }).end('{"error":"Request too large"}');
      req.destroy();
      return;
    }
    const upstream = http.request(
      {
        host: "127.0.0.1",
        port: opts.consolePort,
        method: req.method,
        path: url.pathname,
        headers: {
          "content-type": req.headers["content-type"] ?? "application/json",
          ...(req.headers["content-length"] ? { "content-length": req.headers["content-length"] } : {}),
          ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}),
          "user-agent": req.headers["user-agent"] ?? "",
          "x-forwarded-for": relayPeer(req.socket) ?? req.socket.remoteAddress ?? "",
        },
        timeout: 60_000,
      },
      (up) => {
        res.writeHead(up.statusCode ?? 502, { "content-type": up.headers["content-type"] ?? "application/octet-stream", "cache-control": "no-store" });
        up.pipe(res);
      }
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" });
      res.end('{"error":"Console unavailable"}');
    });
    let seen = 0;
    req.on("data", (chunk: Buffer) => {
      seen += chunk.length;
      if (seen > MAX_BODY) {
        upstream.destroy();
        req.destroy();
      }
    });
    req.pipe(upstream);
  });
  server.headersTimeout = 20_000;
  server.requestTimeout = 90_000;

  await new Promise<void>((resolve, reject) => {
    server.once("error", (e: NodeJS.ErrnoException) =>
      reject(e.code === "EADDRINUSE" ? new Error(`Port ${GATEWAY_PORT} is already in use by another program, so computers cannot connect.`) : e)
    );
    server.listen(GATEWAY_PORT, "0.0.0.0", () => resolve());
  });
  const urls = reachableUrls();
  opts.log(`Agent gateway listening on port ${GATEWAY_PORT} (${urls.join(", ")})`);
  const spki = new X509Certificate(cert).publicKey.export({ type: "spki", format: "der" });
  const privateKey = createPrivateKey(key);
  const sign = (data: Buffer) => rsaSign("sha256", data, privateKey);
  return { urls, fingerprint, pubkey, server, spki, sign, stop: () => new Promise((r) => server.close(() => r())) };
}

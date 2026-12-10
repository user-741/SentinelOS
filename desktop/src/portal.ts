/**
 * Staff portal server: lets staff on other PCs reach the self-service portal, and nothing else.
 *
 * - HTTPS on 0.0.0.0:47330. Its own certificate lists this computer's name and addresses, so a browser
 *   accepts it once the PC trusts it (the agent can do that, see "Get IT help" in Settings).
 * - Forwards only portal pages, the portal and sign-in APIs and the static files they need. The
 *   console (dashboards, devices, settings) is never reachable through this port.
 * - Accepts changes only from pages it served itself (Origin check), then forwards them as same-origin.
 */
import { createHash, X509Certificate } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import selfsigned from "selfsigned";

export const PORTAL_PORT = 47330;
const MAX_BODY = 1024 * 1024;

const GET_OK = [/^\/portal(\/.*)?$/, /^\/_next\/static\/.+$/, /^\/icons\/[\w.-]+$/, /^\/icon\.svg$/, /^\/favicon\.ico$/];
const WRITE_OK = [/^\/api\/auth\/(login|logout)$/, /^\/api\/portal\/.+$/];

export function portalAllowed(method: string, pathname: string) {
  if (method === "GET" || method === "HEAD") return GET_OK.some((r) => r.test(pathname));
  if (["POST", "PATCH", "DELETE"].includes(method)) return WRITE_OK.some((r) => r.test(pathname));
  return false;
}

/** Names and addresses other computers use for this one. */
export function portalNames() {
  const dns = [os.hostname(), `${os.hostname()}.local`, "localhost"];
  const ips = ["127.0.0.1"];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (/vethernet|wsl|virtualbox|vmware|hyper-v|docker/i.test(name)) continue;
    for (const a of addrs ?? []) if (a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")) ips.push(a.address);
  }
  return { dns: [...new Set(dns.map((d) => d.toLowerCase()))], ips: [...new Set(ips)] };
}

async function loadOrCreateCert(dir: string, encrypt: (s: string) => Buffer, decrypt: (b: Buffer) => string) {
  fs.mkdirSync(dir, { recursive: true });
  const certFile = path.join(dir, "portal-cert.pem");
  const keyFile = path.join(dir, "portal-key.bin");
  const names = portalNames();
  const want = JSON.stringify(names);
  if (fs.existsSync(certFile) && fs.existsSync(keyFile)) {
    const cert = fs.readFileSync(certFile, "utf8");
    const x = new X509Certificate(cert);
    const have = x.subjectAltName ?? "";
    const covers = names.dns.every((d) => have.includes(`DNS:${d}`)) && names.ips.every((ip) => have.includes(`IP Address:${ip}`));
    if (covers && new Date(x.validTo).getTime() > Date.now() + 30 * 86_400_000) return { cert, key: decrypt(fs.readFileSync(keyFile)) };
  }
  // Browsers reject certificates valid for more than about 13 months.
  const pems = await selfsigned.generate([{ name: "commonName", value: names.dns[0] }, { name: "organizationName", value: "SentinelOS staff portal" }], {
    keySize: 2048,
    algorithm: "sha256",
    notAfterDate: new Date(Date.now() + 390 * 86_400_000),
    extensions: [
      { name: "basicConstraints", cA: false, critical: true },
      { name: "keyUsage", digitalSignature: true, keyEncipherment: true, critical: true },
      { name: "extKeyUsage", serverAuth: true },
      { name: "subjectAltName", altNames: [...names.dns.map((value) => ({ type: 2, value })), ...names.ips.map((ip) => ({ type: 7, ip }))] },
    ],
  } as never);
  fs.writeFileSync(certFile, pems.cert);
  fs.writeFileSync(keyFile, encrypt(pems.private), { mode: 0o600 });
  void want;
  return { cert: pems.cert, key: pems.private };
}

const page = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:Segoe UI,Arial,sans-serif;background:#0f1218;color:#e6e8eb;max-width:560px;margin:60px auto;padding:0 16px"><h1 style="font-size:20px">${title}</h1><p>${body}</p></body></html>`;

export type PortalInfo = { url: string; certPem: string; fingerprint: string; stop: () => Promise<void> };

export async function startPortal(opts: { dataDir: string; consolePort: number; encrypt: (s: string) => Buffer; decrypt: (b: Buffer) => string; log: (m: string) => void }): Promise<PortalInfo> {
  const { cert, key } = await loadOrCreateCert(path.join(opts.dataDir, "gateway"), opts.encrypt, opts.decrypt);
  const fingerprint = createHash("sha256").update(new X509Certificate(cert).raw).digest("hex").toUpperCase();

  const server = https.createServer({ cert, key, minVersion: "TLSv1.2" }, (req, res) => {
    const url = new URL(req.url ?? "/", "https://portal");
    const method = req.method ?? "GET";
    const security = { "strict-transport-security": "max-age=31536000", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "same-origin" };
    if (url.pathname === "/") {
      res.writeHead(302, { location: "/portal", ...security }).end();
      return;
    }
    if (!portalAllowed(method, url.pathname)) {
      res.writeHead(404, { "content-type": "text/html; charset=utf-8", ...security }).end(page("Not here", 'This address is only for the IT help portal. <a style="color:#5aa7ff" href="/portal">Go to IT help</a>.'));
      return;
    }
    // Changes must come from the portal's own pages.
    if (method !== "GET" && method !== "HEAD") {
      const origin = req.headers.origin;
      if (origin && origin !== `https://${req.headers.host}`) {
        res.writeHead(403, { "content-type": "application/json", ...security }).end('{"error":"Cross-origin request blocked"}');
        return;
      }
    }
    if (Number(req.headers["content-length"] ?? 0) > MAX_BODY) {
      res.writeHead(413, { "content-type": "application/json" }).end('{"error":"Request too large"}');
      req.destroy();
      return;
    }
    const pass = ["accept", "accept-language", "content-type", "content-length", "cookie", "user-agent", "rsc", "next-router-state-tree", "next-router-prefetch", "next-router-segment-prefetch", "next-url", "if-none-match"];
    const headers: Record<string, string> = { "x-forwarded-for": req.socket.remoteAddress ?? "", "x-forwarded-proto": "https" };
    for (const h of pass) {
      const v = req.headers[h];
      if (typeof v === "string") headers[h] = v;
    }
    if (method !== "GET" && method !== "HEAD") headers.origin = `http://127.0.0.1:${opts.consolePort}`;
    const upstream = http.request({ host: "127.0.0.1", port: opts.consolePort, method, path: url.pathname + url.search, headers, timeout: 60_000 }, (up) => {
      const out: Record<string, string | string[]> = { ...security };
      for (const [k, v] of Object.entries(up.headers)) {
        if (v === undefined || ["connection", "keep-alive", "transfer-encoding", "strict-transport-security"].includes(k)) continue;
        if (k === "set-cookie") out[k] = (Array.isArray(v) ? v : [v]).map((c) => (/;\s*secure/i.test(c) ? c : `${c}; Secure`));
        else if (k === "location" && typeof v === "string") out[k] = v.replace(`http://127.0.0.1:${opts.consolePort}`, "");
        else out[k] = v as string;
      }
      res.writeHead(up.statusCode ?? 502, out);
      up.pipe(res);
    });
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/html; charset=utf-8" });
      res.end(page("IT help is starting", "Try again in a minute."));
    });
    let seen = 0;
    req.on("data", (c: Buffer) => {
      seen += c.length;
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
    server.once("error", reject);
    server.listen(PORTAL_PORT, "0.0.0.0", () => resolve());
  });
  const url = `https://${os.hostname()}:${PORTAL_PORT}/portal`;
  opts.log(`Staff portal listening on port ${PORTAL_PORT} (${url})`);
  return { url, certPem: cert, fingerprint, stop: () => new Promise((r) => server.close(() => r())) };
}

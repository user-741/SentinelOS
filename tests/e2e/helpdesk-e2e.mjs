// End-to-end test of the helpdesk against a running SentinelOS desktop app: the staff portal through its
// own HTTPS port, invites, what staff can and can't see, replies and internal notes, SLA due times and
// pausing, emails to the requester (local SMTP server), email-to-ticket (local IMAP server, see
// IMAP_HOST/IMAP_PORT/IMAP_USER/IMAP_PASS) and the "Get IT help" agent setting.
// Usage: EMAIL=<admin> PASSWORD=<pw> [IMAP_PORT=1143 IMAP_USER=... IMAP_PASS=...] node tests/e2e/helpdesk-e2e.mjs
import https from "node:https";
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
// The Windows agent's current version, from the code, so this test never needs editing for a new agent.
const AGENT_VERSION = /AGENT_VERSION = "([^"]+)"/.exec(fs.readFileSync(new URL("../../src/lib/agent-version.ts", import.meta.url), "utf8"))[1];
import { SMTPServer } from "smtp-server";

const CONSOLE = process.env.CONSOLE ?? "http://127.0.0.1:47310";
const GATEWAY = process.env.GATEWAY ?? "https://127.0.0.1:47320";
const SMTP_PORT = 47393;
const PORTAL = process.env.PORTAL ?? "https://127.0.0.1:47330";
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


/** A browser talking to the portal port: keeps its own cookie, sends the portal's Origin on changes. */
function portalClient() {
  let jar = "";
  let peer = null;
  const req = (method, path, body, { origin } = {}) =>
    new Promise((resolve, reject) => {
      const u = new URL(PORTAL + path);
      const data = body === undefined ? undefined : JSON.stringify(body);
      const r = https.request(
        { host: u.hostname, port: u.port, path: u.pathname + u.search, method, agent: false, rejectUnauthorized: false, headers: { cookie: jar, ...(data ? { "content-type": "application/json", "content-length": Buffer.byteLength(data) } : {}), ...(method !== "GET" ? { origin: origin ?? `https://${u.host}` } : {}) } },
        (res) => {
          peer = res.socket.getPeerCertificate();
          const sc = res.headers["set-cookie"];
          if (sc) for (const c of sc) if (c.startsWith("sentinel_session=")) jar = c.split(";")[0];
          let buf = "";
          res.on("data", (c) => (buf += c));
          res.on("end", () => { let json = null; try { json = JSON.parse(buf); } catch {} resolve({ status: res.statusCode, json, text: buf, headers: res.headers }); });
        },
      );
      r.on("error", reject);
      if (data) r.write(data);
      r.end();
    });
  return { req, cookie: () => jar, peer: () => peer };
}

async function main() {
  const mails = [];
  const smtp = new SMTPServer({ authOptional: true, disabledCommands: ["STARTTLS"], onData(stream, session, cb) { let b = ""; stream.on("data", (c) => (b += c)); stream.on("end", () => { mails.push({ to: session.envelope.rcptTo.map((r) => r.address), body: b }); cb(); }); } });
  smtp.listen(SMTP_PORT, "127.0.0.1");
  const mailTo = (addr, text) => mails.find((m) => m.to.includes(addr) && m.body.includes(text));

  check("administrator signs in", (await consoleReq("POST", "/api/auth/login", { email: process.env.EMAIL, password: process.env.PASSWORD })).status === 200);
  check("email server saves", (await consoleReq("PUT", "/api/notifications/smtp", { host: "127.0.0.1", port: SMTP_PORT, secure: false, from: "IT help <helpdesk@example.com>" })).status === 200);
  check("helpdesk settings save", (await consoleReq("PUT", "/api/settings/helpdesk", { portalTitle: "Acme IT help", emailRequesters: true, staffShortcut: false })).status === 200);
  const sla = { enabled: true, hours: null, targets: { CRITICAL: { responseMinutes: 30, resolveMinutes: 240 }, HIGH: { responseMinutes: 60, resolveMinutes: 480 }, MEDIUM: { responseMinutes: 240, resolveMinutes: 1440 }, LOW: { responseMinutes: 480, resolveMinutes: 2880 } } };
  check("SLA targets save (around the clock)", (await consoleReq("PUT", "/api/settings/sla", sla)).status === 200);
  check("a resolve time shorter than the response time is refused", (await consoleReq("PUT", "/api/settings/sla", { ...sla, targets: { ...sla.targets, LOW: { responseMinutes: 600, resolveMinutes: 60 } } })).status === 422);

  // Two employees: Jane gets portal access, Bob doesn't.
  const stamp = Date.now();
  const jane = (await consoleReq("POST", "/api/employees", { name: "Jane Portal", email: `jane.${stamp}@example.com`, department: "Sales", jobTitle: "Manager" })).json.employee;
  const bob = (await consoleReq("POST", "/api/employees", { name: "Bob Other", email: `bob.${stamp}@example.com`, department: "Sales", jobTitle: "Rep" })).json.employee;
  check("two employees added", !!jane?.id && !!bob?.id);
  const inv = await consoleReq("POST", `/api/employees/${jane.id}/portal`);
  check("invite link created and emailed", inv.status === 200 && /\/portal\/welcome\?token=/.test(inv.json?.link ?? "") && inv.json.emailed === true, inv.text.slice(0, 160));
  check("Jane gets the invite email", !!(await until(() => mailTo(jane.email, "Your IT help portal"), 15_000, 500)));
  const token = new URL(inv.json.link).searchParams.get("token");

  /* ---------- Portal through its own HTTPS port ---------- */
  const staff = portalClient();
  const w = await staff.req("GET", `/portal/welcome?token=${token}`);
  check("the welcome page opens through the portal port", w.status === 200 && w.text.includes("Choose a password for") && w.text.includes("Jane"));
  const san = staff.peer()?.subjectaltname ?? "";
  check("the portal certificate lists this computer's name and addresses", san.includes("DNS:") && san.includes("IP Address:127.0.0.1"), san.slice(0, 120));
  check("a weak password is refused", (await staff.req("POST", "/api/portal/welcome", { token, password: "short" })).status === 422);
  const pw = "Portal-Pass-2026!";
  const welcome = await staff.req("POST", "/api/portal/welcome", { token, password: pw });
  check("Jane chooses her password and is signed in", welcome.status === 200 && !!staff.cookie(), welcome.text.slice(0, 120));
  check("the session cookie is Secure on the portal port", /;\s*Secure/i.test((welcome.headers["set-cookie"] ?? []).join(";")));
  check("the invite link only works once", (await staff.req("POST", "/api/portal/welcome", { token, password: pw })).status === 410);
  const home = await staff.req("GET", "/portal");
  check("Jane sees the portal with its name", home.status === 200 && home.text.includes("Ask for help") && home.text.includes("Acme IT help"));
  check("the portal port doesn't serve the console", (await staff.req("GET", "/tickets")).status === 404 && (await staff.req("GET", "/api/devices")).status === 404 && (await staff.req("GET", "/settings")).status === 404);
  check("changes from another site are refused", (await staff.req("POST", "/api/portal/tickets", { title: "x", description: "y" }, { origin: "https://evil.example" })).status === 403);

  const made = await staff.req("POST", "/api/portal/tickets", { title: "Outlook won't open", description: "It says the profile is corrupt.", priority: "HIGH" });
  check("Jane raises a request", made.status === 201 && !!made.json?.ticket?.id, made.text.slice(0, 160));
  const tid = made.json.ticket.id, tnum = made.json.ticket.number;
  const crit = await staff.req("POST", "/api/portal/tickets", { title: "Everything", description: "x", priority: "CRITICAL" });
  check("a staff member can't set Critical (that's IT's call)", crit.status === 400 || crit.status === 422, String(crit.status));
  check("Jane gets a confirmation email with the ticket number", !!(await until(() => mailTo(jane.email, `[#${tnum}]`), 15_000, 500)));

  // What Jane's account can't do on the console itself
  const asJane = (p) => fetch(CONSOLE + p, { headers: { cookie: staff.cookie() }, redirect: "manual" });
  check("her account gets no console data", (await asJane("/api/tickets")).status >= 400 && (await asJane("/api/v1/devices")).status === 403);
  const consolePage = await asJane("/tickets");
  check("console pages send her to the portal", consolePage.status === 307 && (consolePage.headers.get("location") ?? "").includes("/portal"), `${consolePage.status} ${consolePage.headers.get("location")}`);

  /* ---------- Technician side ---------- */
  const t1 = (await consoleReq("GET", `/api/v1/tickets?limit=1000`)).json;
  let ticket = null;
  for (let cur = null, page = t1; page; ) {
    ticket = page.data.find((t) => t.id === tid) ?? ticket;
    if (ticket || !page.nextCursor) break;
    page = (await consoleReq("GET", `/api/v1/tickets?limit=1000&cursor=${page.nextCursor}`)).json;
  }
  check("the ticket is for Jane, from the portal, with SLA due times", ticket?.requester?.id === jane.id && ticket.source === "PORTAL" && !!ticket.responseDueAt && !!ticket.resolveDueAt, JSON.stringify(ticket ?? {}).slice(0, 200));
  const respMin = ticket ? (new Date(ticket.responseDueAt) - new Date(ticket.createdAt)) / 60000 : 0;
  check("High priority gets a 1-hour response time", Math.round(respMin) === 60, String(respMin));
  const tpage = (await consoleReq("GET", `/tickets/${tid}`)).text;
  check("the technician's page shows who it's for and the SLA", tpage.includes("Jane Portal") && tpage.includes("First response") && tpage.includes("from the staff portal"));

  check("add an internal note", (await consoleReq("POST", `/api/tickets/${tid}/comments`, { body: "SECRET-INTERNAL checked the mailbox size" })).status === 201);
  check("reply to Jane", (await consoleReq("POST", `/api/tickets/${tid}/comments`, { body: "Please restart Outlook in safe mode.", toRequester: true })).status === 201);
  const pt = (await staff.req("GET", `/portal/tickets/${tid}`)).text;
  check("Jane sees the reply but not the internal note", pt.includes("Please restart Outlook in safe mode.") && !pt.includes("SECRET-INTERNAL"));
  check("Jane gets the reply by email", !!(await until(() => mailTo(jane.email, "safe mode"), 15_000, 500)));
  check("internal notes are never emailed", !mails.some((m) => m.body.includes("SECRET-INTERNAL")));
  const afterReply = (await consoleReq("GET", `/tickets/${tid}`)).text;
  check("the reply counts as the first response", afterReply.includes("Met"));

  check("set the ticket to waiting on Jane", (await consoleReq("PATCH", `/api/tickets/${tid}`, { status: "WAITING" })).status === 200);
  check("the SLA clock is paused while waiting", (await consoleReq("GET", `/tickets/${tid}`)).text.includes("clock is stopped"));
  check("Jane sees that IT needs her reply", (await staff.req("GET", "/portal")).text.includes("IT needs a reply from you"));
  check("Jane replies", (await staff.req("POST", `/api/portal/tickets/${tid}/comments`, { body: "Safe mode works." })).status === 201);
  const resumed = (await consoleReq("GET", `/tickets/${tid}`)).text;
  check("her reply reopens it and restarts the clock", resumed.includes("Open") && !resumed.includes("clock is stopped"));

  check("resolve it", (await consoleReq("PATCH", `/api/tickets/${tid}`, { status: "RESOLVED", resolution: "Rebuilt the Outlook profile." })).status === 200);
  check("Jane is emailed that it's resolved", !!(await until(() => mailTo(jane.email, "Rebuilt the Outlook profile"), 15_000, 500)));
  check("Jane is asked whether it's fixed", (await staff.req("GET", `/portal/tickets/${tid}`)).text.includes("Is it working for you now?"));
  check("Jane says it's still not working", (await staff.req("PATCH", `/api/portal/tickets/${tid}`, { action: "reopen" })).status === 200);
  check("that opens it again", (await consoleReq("GET", `/tickets/${tid}`)).text.includes("Still not fixed."));
  await consoleReq("PATCH", `/api/tickets/${tid}`, { status: "RESOLVED" });
  check("Jane confirms it's fixed", (await staff.req("PATCH", `/api/portal/tickets/${tid}`, { action: "close" })).status === 200);
  check("the ticket is closed", (await staff.req("GET", "/portal")).text.includes("Closed requests"));

  // Bob's ticket stays private
  const bobT = (await consoleReq("POST", "/api/tickets", { title: "Bob's private request", description: "x", requesterId: bob.id })).json.ticket;
  const peek = await staff.req("GET", `/portal/tickets/${bobT.id}`);
  check("Jane can't see someone else's ticket", !peek.text.includes("Bob's private request"));
  check("or change it", (await staff.req("PATCH", `/api/portal/tickets/${bobT.id}`, { action: "close" })).status === 404);
  check("or comment on it", (await staff.req("POST", `/api/portal/tickets/${bobT.id}/comments`, { body: "hi" })).status === 404);
  const loose = (await consoleReq("POST", "/api/tickets", { title: "No requester", description: "x" })).json.ticket;
  check("replying to a ticket that isn't for anyone explains why it can't", (await consoleReq("POST", `/api/tickets/${loose.id}/comments`, { body: "hi", toRequester: true })).status === 422);

  /* ---------- Overdue view ---------- */
  check("the Overdue view loads", (await consoleReq("GET", "/tickets?view=overdue")).status === 200);

  /* ---------- Email to ticket ---------- */
  const imapPort = Number(process.env.IMAP_PORT ?? 0);
  if (imapPort) {
    const mailIn = { enabled: true, host: "127.0.0.1", port: imapPort, secure: false, user: process.env.IMAP_USER, password: process.env.IMAP_PASS, folder: "INBOX", acceptUnknown: false };
    const test = await consoleReq("POST", "/api/settings/mail-in/test", mailIn);
    check("the mailbox connection test works", test.status === 200 && test.json?.message?.startsWith("Connected"), test.text.slice(0, 160));
    check("a wrong password is reported", (await consoleReq("POST", "/api/settings/mail-in/test", { ...mailIn, password: "wrong" })).status === 422);
    const { ImapFlow } = await import("imapflow");
    const box = new ImapFlow({ host: "127.0.0.1", port: imapPort, secure: false, auth: { user: process.env.IMAP_USER, pass: process.env.IMAP_PASS }, logger: false });
    await box.connect();
    const put = (from, subject, text, extra = "") => box.append("INBOX", `From: ${from}\r\nTo: helpdesk@example.com\r\nSubject: ${subject}\r\nMessage-ID: <${crypto.randomUUID()}@e2e.test>\r\nDate: ${new Date().toUTCString()}\r\n${extra}Content-Type: text/plain; charset=utf-8\r\n\r\n${text}\r\n`);
    await put(`Jane Portal <${jane.email}>`, `Laptop fan is noisy ${stamp}`, "It's very loud since this morning.");
    await put(`Jane Portal <${jane.email}>`, `RE: [#${tnum}] Outlook won't open`, `It broke again ${stamp}.\r\n\r\nOn Tue, IT <helpdesk@example.com> wrote:\r\n> Rebuilt the Outlook profile.`);
    await put(`Stranger <stranger.${stamp}@elsewhere.test>`, `Buy now ${stamp}`, "spam");
    await put(`Jane Portal <${jane.email}>`, `Out of office ${stamp}`, "I'm away.", "Auto-Submitted: auto-replied\r\n");
    await put(`Bob Other <${bob.email}>`, `RE: [#${tnum}] Outlook won't open`, `Bob trying to add to Jane's ticket ${stamp}`);
    check("save the mailbox settings", (await consoleReq("PUT", "/api/settings/mail-in", mailIn)).status === 200);
    const findT = async (title) => {
      for (let page = (await consoleReq("GET", "/api/v1/tickets?limit=1000")).json; page; page = page.nextCursor ? (await consoleReq("GET", `/api/v1/tickets?limit=1000&cursor=${page.nextCursor}`)).json : null) {
        const t = page.data.find((x) => x.title.includes(title));
        if (t) return t;
      }
      return null;
    };
    const fan = await until(() => findT(`Laptop fan is noisy ${stamp}`), 90_000, 3000);
    check("a new email opens a ticket for Jane", fan?.requester?.id === jane.id && fan.source === "EMAIL", JSON.stringify(fan ?? {}).slice(0, 160));
    const reopened = await until(async () => { const p = (await consoleReq("GET", `/tickets/${tid}`)).text; return p.includes(`It broke again ${stamp}`) ? p : null; }, 30_000, 2000);
    check("a reply with [#number] lands on her ticket, without the quoted text", !!reopened && !reopened.slice(reopened.indexOf(`It broke again ${stamp}`), reopened.indexOf(`It broke again ${stamp}`) + 400).includes("Rebuilt the Outlook profile.</p>"));
    check("and opens the closed ticket again", (await staff.req("GET", `/portal/tickets/${tid}`)).text.includes(`It broke again ${stamp}`) && !(await staff.req("GET", "/portal")).text.includes(`Closed requests`));
    check("unknown senders don't open tickets", !(await findT(`Buy now ${stamp}`)));
    check("auto-replies don't open tickets", !(await findT(`Out of office ${stamp}`)));
    check("someone else can't add to Jane's ticket by email", !(await consoleReq("GET", `/tickets/${tid}`)).text.includes(`Bob trying to add`) && !(await findT(`Outlook won't open`))?.title?.startsWith("RE:"));
    const status = await box.status("INBOX", { unseen: true });
    check("handled emails are marked as read", status.unseen === 0, `unseen ${status.unseen}`);
    await box.logout();
    await consoleReq("PUT", "/api/settings/mail-in", { ...mailIn, enabled: false });
  } else console.log("(IMAP_PORT not set: skipping email-to-ticket)");

  /* ---------- Get IT help on managed PCs ---------- */
  const tok = await consoleReq("POST", "/api/enrollment-tokens", { maxUses: 1 });
  const etoken = /-Token '(set_[^']+)'/.exec(tok.json.command)[1];
  const fingerprint = /\$fp='([A-F0-9]{64})'/.exec(tok.json.command)[1];
  const hostname = "HELP-PC-" + Math.floor(Math.random() * 9000 + 1000);
  const f = { hostname, osName: "Windows 11 Pro", osVersion: "24H2", osBuild: "26100", manufacturer: "Dell", model: "X", serialNumber: "H" + hostname, cpuModel: "i5", cpuCores: 4, totalRamBytes: 8e9, totalDiskBytes: 2e11, freeDiskBytes: 1e11, ipAddress: "192.168.1.70", macAddress: "00-15-5D-01-02-10", uptimeSec: 60 };
  const cred = (await gatewayReq("POST", "/api/agent/enroll", { body: { token: etoken, agentId: crypto.randomUUID(), agentVersion: AGENT_VERSION, facts: f }, fingerprint })).json.credential;
  const ci = () => gatewayReq("POST", "/api/agent/checkin", { body: { agentVersion: AGENT_VERSION, facts: f, metrics: { cpuPercent: 1, memoryPercent: 1, diskPercent: 1, processCount: 1 } }, credential: cred, fingerprint });
  const off = (await ci()).json;
  check("with the setting off, agents are told to remove the shortcut", off?.portal?.enabled === false);
  check("agents are on the current script version, so they don't re-download it", off?.latestAgentVersion === AGENT_VERSION);
  await consoleReq("PUT", "/api/settings/helpdesk", { portalTitle: "Acme IT help", emailRequesters: true, staffShortcut: true });
  const on = (await ci()).json;
  const pem = on?.portal?.cert ? Buffer.from(on.portal.cert, "base64").toString() : "";
  let certOk = false;
  try { const x = new crypto.X509Certificate(pem); certOk = !x.ca && x.subject.includes("O=SentinelOS staff portal") && x.subject === x.issuer && (x.keyUsage ?? []).includes("1.3.6.1.5.5.7.3.1"); } catch {}
  check("with it on, agents get the portal address and a certificate that can't sign others", on?.portal?.enabled === true && /^https:\/\/.+:47330\/portal$/.test(on.portal.url) && certOk, JSON.stringify(on?.portal ?? {}).slice(0, 120));
  check("it's the certificate the portal actually uses", pem.includes(Buffer.from(staff.peer()?.raw ?? []).toString("base64").slice(10, 60)) || crypto.createHash("sha256").update(new crypto.X509Certificate(pem).raw).digest("hex") === crypto.createHash("sha256").update(staff.peer().raw).digest("hex"));
  await consoleReq("PUT", "/api/settings/helpdesk", { portalTitle: "", emailRequesters: true, staffShortcut: false });

  /* ---------- Turning access off ---------- */
  check("turn off Jane's portal access", (await consoleReq("DELETE", `/api/employees/${jane.id}/portal`)).status === 200);
  const after = await staff.req("GET", "/portal");
  check("she's signed out", after.status === 307 && (after.headers.location ?? "").includes("/portal/login"), `${after.status} ${after.headers.location}`);
  check("and can't sign in again", (await staff.req("POST", "/api/auth/login", { email: jane.email, password: pw })).status === 401);

  if (!process.env.KEEP_DATA) {
    await consoleReq("DELETE", `/api/devices/${(await consoleReq("GET", `/api/devices?q=${hostname}`)).json.rows?.[0]?.id ?? "x"}`, { confirmHostname: hostname });
  }
  smtp.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });

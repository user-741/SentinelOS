// End-to-end test of the Microsoft 365 integration against a fake Microsoft Graph server.
// Start the app with SENTINEL_GRAPH_URL and SENTINEL_LOGIN_URL set to http://127.0.0.1:47394.
// Usage: EMAIL=<admin> PASSWORD=<pw> node tests/e2e/m365-e2e.mjs
import http from "node:http";

const CONSOLE = process.env.CONSOLE ?? "http://127.0.0.1:47310";
const PORT = 47394;
const results = [];
let cookie = "";
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
async function consoleReq(method, path, body) {
  const r = await fetch(CONSOLE + path, { method, headers: { "content-type": "application/json", cookie }, body: body ? JSON.stringify(body) : undefined, redirect: "manual" });
  const sc = r.headers.get("set-cookie");
  if (sc && sc.startsWith("sentinel_session=")) cookie = sc.split(";")[0];
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}

const TENANT = "11111111-2222-3333-4444-555555555555";
const CLIENT = "66666666-7777-8888-9999-000000000000";
const SECRET = "good-secret";
const users = {
  "jane@corp.test": { id: "u-jane", displayName: "Jane Cloud", accountEnabled: true, onPremisesSyncEnabled: null, lastPasswordChangeDateTime: "2026-10-01T00:00:00Z", passwordPolicies: "None", signInActivity: { lastSuccessfulSignInDateTime: new Date().toISOString() }, licences: ["SPE_E3"], methods: ["#microsoft.graph.passwordAuthenticationMethod", "#microsoft.graph.microsoftAuthenticatorAuthenticationMethod"] },
  "blocked@corp.test": { id: "u-blocked", displayName: "Blocked Person", accountEnabled: false, onPremisesSyncEnabled: null, lastPasswordChangeDateTime: null, passwordPolicies: null, signInActivity: { lastSuccessfulSignInDateTime: null }, licences: [], methods: ["#microsoft.graph.passwordAuthenticationMethod"] },
  "synced@corp.test": { id: "u-synced", displayName: "Synced Person", accountEnabled: false, onPremisesSyncEnabled: true, lastPasswordChangeDateTime: null, passwordPolicies: null, signInActivity: { lastSuccessfulSignInDateTime: null }, licences: ["SPE_E3"], methods: [] },
};
const byId = (id) => Object.entries(users).find(([, u]) => u.id === id);
const calls = [];
const graph = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const u = new URL(req.url, "http://x");
    const send = (status, j) => { res.writeHead(status, { "content-type": "application/json" }); res.end(j === undefined ? "" : JSON.stringify(j)); };
    calls.push({ method: req.method, path: u.pathname, body });
    if (req.method === "POST" && u.pathname === `/${TENANT}/oauth2/v2.0/token`) {
      const p = new URLSearchParams(body);
      if (p.get("client_id") !== CLIENT) return send(400, { error: "unauthorized_client", error_description: "AADSTS700016: Application not found" });
      if (p.get("client_secret") !== SECRET) return send(401, { error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided." });
      return send(200, { access_token: "tok-123", expires_in: 3600, token_type: "Bearer" });
    }
    if (req.headers.authorization !== "Bearer tok-123") return send(401, { error: { code: "InvalidAuthenticationToken", message: "Access token is empty." } });
    let m;
    if (req.method === "GET" && u.pathname === "/v1.0/users") return send(200, { value: [{ id: "u-jane" }] });
    if (req.method === "GET" && (m = /^\/v1\.0\/users\/([^/]+)$/.exec(u.pathname))) {
      const key = decodeURIComponent(m[1]).toLowerCase();
      const x = users[key] ?? byId(key)?.[1];
      if (!x) return send(404, { error: { code: "Request_ResourceNotFound", message: "Resource does not exist" } });
      const sel = u.searchParams.get("$select") ?? "";
      return send(200, { id: x.id, displayName: x.displayName, userPrincipalName: key.includes("@") ? key : byId(key)[0], accountEnabled: x.accountEnabled, onPremisesSyncEnabled: x.onPremisesSyncEnabled, lastPasswordChangeDateTime: x.lastPasswordChangeDateTime, passwordPolicies: x.passwordPolicies, ...(sel.includes("signInActivity") ? { signInActivity: x.signInActivity } : {}) });
    }
    if (req.method === "GET" && (m = /^\/v1\.0\/users\/([^/]+)\/licenseDetails$/.exec(u.pathname))) return send(200, { value: (byId(m[1])?.[1].licences ?? []).map((s) => ({ skuPartNumber: s })) });
    if (req.method === "GET" && (m = /^\/v1\.0\/users\/([^/]+)\/authentication\/methods$/.exec(u.pathname))) return send(200, { value: (byId(m[1])?.[1].methods ?? []).map((t) => ({ "@odata.type": t })) });
    if (req.method === "GET" && u.pathname.startsWith("/v1.0/identityProtection/riskyUsers/")) return send(403, { error: { code: "Authorization_RequestDenied", message: "Insufficient privileges" } });
    if (req.method === "PATCH" && (m = /^\/v1\.0\/users\/([^/]+)$/.exec(u.pathname))) {
      const x = byId(m[1])?.[1];
      if (!x) return send(404, {});
      if (x.onPremisesSyncEnabled) return send(400, { error: { code: "Request_BadRequest", message: "Unable to update the specified properties for on-premises mastered Directory Sync objects" } });
      const b = JSON.parse(body || "{}");
      if (Object.keys(b).some((k) => k !== "accountEnabled")) return send(400, { error: { code: "Request_BadRequest", message: "unexpected property" } });
      x.accountEnabled = b.accountEnabled;
      return send(204);
    }
    if (req.method === "POST" && (m = /^\/v1\.0\/users\/([^/]+)\/revokeSignInSessions$/.exec(u.pathname))) return send(200, { value: true });
    send(404, { error: { code: "NotFound", message: `fake Graph has no ${req.method} ${u.pathname}` } });
  });
});

async function main() {
  await new Promise((r) => graph.listen(PORT, "127.0.0.1", r));
  check("administrator signs in", (await consoleReq("POST", "/api/auth/login", { email: process.env.EMAIL, password: process.env.PASSWORD })).status === 200);
  await consoleReq("DELETE", "/api/settings/m365");
  check("checking an account before connecting explains what to do", (await consoleReq("GET", "/api/m365/account?upn=jane@corp.test")).json?.error?.includes("Connect Microsoft 365"));
  const s = { tenantId: TENANT, clientId: CLIENT, clientSecret: SECRET, cloud: "global" };
  check("a bad tenant ID is refused", (await consoleReq("PUT", "/api/settings/m365", { ...s, tenantId: "not a tenant" })).status === 422);
  const wrong = await consoleReq("POST", "/api/settings/m365/test", { ...s, clientSecret: "wrong" });
  check("a wrong secret is explained", wrong.status === 422 && wrong.json?.error?.includes("client secret is wrong or has expired"), wrong.text.slice(0, 160));
  const good = await consoleReq("POST", "/api/settings/m365/test", s);
  check("the connection test works", good.status === 200 && good.json?.message?.startsWith("Connected"), good.text.slice(0, 120));
  check("save the connection", (await consoleReq("PUT", "/api/settings/m365", s)).status === 200);
  check("the secret is never sent back", !(await consoleReq("GET", "/settings")).text.includes(SECRET));
  check("saving again without the secret keeps it", (await consoleReq("PUT", "/api/settings/m365", { ...s, clientSecret: undefined })).status === 200 && (await consoleReq("POST", "/api/settings/m365/test", { ...s, clientSecret: undefined })).status === 200);

  const jane = await consoleReq("GET", "/api/m365/account?upn=Jane@Corp.test");
  check("a healthy account says nothing would stop them", jane.status === 200 && jane.json.verdict.startsWith("Nothing on Jane Cloud's") && jane.json.account.mfaMethods.join() === "Microsoft Authenticator" && jane.json.account.licenses.join() === "SPE_E3", jane.text.slice(0, 200));
  check("a missing optional permission doesn't break the check", jane.json?.account?.riskLevel === null);
  const blocked = await consoleReq("GET", "/api/m365/account?upn=blocked@corp.test");
  check("a blocked account is explained with the fix", blocked.json?.verdict?.includes("sign-in is blocked") && blocked.json.reasons[0].fix === "unblock" && blocked.json.reasons.some((r) => r.text.includes("no licence")));
  check("a missing account is explained", (await consoleReq("GET", "/api/m365/account?upn=nobody@corp.test")).json?.verdict?.includes("no Microsoft 365 account"));
  check("a malformed address is refused before calling Microsoft", (await consoleReq("GET", "/api/m365/account?upn=x%27%20or%201")).status === 422 && !calls.some((c) => c.path.includes("x'")));
  check("actions need confirmation", (await consoleReq("POST", "/api/m365/account", { upn: "blocked@corp.test", action: "unblock" })).status === 422);
  const un = await consoleReq("POST", "/api/m365/account", { upn: "blocked@corp.test", action: "unblock", confirm: true });
  check("unblock sign-in", un.status === 200 && un.json.account.accountEnabled === true, un.text.slice(0, 160));
  check("only accountEnabled was sent to Microsoft", calls.some((c) => c.method === "PATCH" && c.body === '{"accountEnabled":true}'));
  const blk = await consoleReq("POST", "/api/m365/account", { upn: "jane@corp.test", action: "block", confirm: true });
  check("an administrator can block sign-in", blk.status === 200 && blk.json.account.accountEnabled === false);
  check("sign out everywhere", (await consoleReq("POST", "/api/m365/account", { upn: "jane@corp.test", action: "revoke", confirm: true })).status === 200 && calls.some((c) => c.path === "/v1.0/users/u-jane/revokeSignInSessions"));
  const syn = await consoleReq("POST", "/api/m365/account", { upn: "synced@corp.test", action: "unblock", confirm: true });
  check("synced accounts are sent back to Active Directory", syn.status === 422 && syn.json.error.includes("Active Directory"));
  check("no request ever mentions a password", !calls.some((c) => /password/i.test(c.body) && !c.path.endsWith("/token")));
  const audit = await consoleReq("GET", "/audit?action=m365");
  check("checks and actions are in the audit log", audit.status === 200 && audit.text.includes("m365.account.block") && audit.text.includes("m365.account.unblock"));
  check("Directory shows the Microsoft 365 check", (await consoleReq("GET", "/directory")).text.includes("Microsoft 365 sign-in address"));
  check("disconnect", (await consoleReq("DELETE", "/api/settings/m365")).status === 200 && (await consoleReq("GET", "/api/m365/account?upn=jane@corp.test")).status === 422);

  graph.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  process.exit(passed === results.length ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });

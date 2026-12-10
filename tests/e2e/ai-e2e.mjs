// End-to-end test of the AI assistant against a fake Ollama server on 127.0.0.1:47395.
// Usage: EMAIL=<admin> PASSWORD=<pw> node tests/e2e/ai-e2e.mjs
import http from "node:http";

const CONSOLE = process.env.CONSOLE ?? "http://127.0.0.1:47310";
const PORT = 47395;
const OLLAMA = `http://127.0.0.1:${PORT}`;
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

const prompts = [];
const fake = http.createServer((q, s) => {
  let body = "";
  q.on("data", (c) => (body += c));
  q.on("end", () => {
    const send = (st, j) => { s.writeHead(st, { "content-type": "application/json" }); s.end(JSON.stringify(j)); };
    if (q.method === "GET" && q.url === "/api/tags") return send(200, { models: [{ name: "llama3.2:latest" }, { name: "qwen2.5:7b" }] });
    if (q.method === "POST" && q.url === "/api/chat") {
      const j = JSON.parse(body);
      if (j.model !== "llama3.2:latest") return send(404, { error: `model "${j.model}" not found, try pulling it first` });
      prompts.push(j.messages.map((m) => m.content).join("\n"));
      return send(200, { model: j.model, message: { role: "assistant", content: "<think>hidden</think>Hi Ada, please restart the PC and tell me if it happens again." }, done: true });
    }
    send(404, { error: "not found" });
  });
});

async function main() {
  await new Promise((r) => fake.listen(PORT, "127.0.0.1", r));
  check("administrator signs in", (await req("POST", "/api/auth/login", { email: process.env.EMAIL, password: process.env.PASSWORD })).status === 200);

  const stamp = Date.now();
  const ada = (await req("POST", "/api/employees", { name: "Ada Lovelace", email: `ada.${stamp}@example.com`, department: "Finance", jobTitle: "Analyst" })).json.employee;
  const t = (await req("POST", "/api/tickets", { title: "Laptop keeps freezing", description: "Since Monday my laptop freezes when I open Excel. My password is hunter2", requesterId: ada.id })).json.ticket;
  check("a ticket with a requester exists", !!t?.id);

  let r = await req("POST", "/api/ai", { kind: "ticket", id: t.id });
  check("the assistant is off until it's turned on", r.status === 422 && /turn it on/i.test(r.json?.error ?? ""), r.json?.error);

  r = await req("POST", "/api/settings/ai/test", { url: "http://127.0.0.1:1" });
  check("a wrong address gives a clear error", r.status === 422 && /couldn't reach ollama/i.test(r.json?.error ?? ""), r.json?.error);
  r = await req("POST", "/api/settings/ai/test", { url: OLLAMA });
  check("test lists the installed models", r.status === 200 && r.json.models.length === 2 && r.json.private === true);
  check("a bad model name is refused", (await req("PUT", "/api/settings/ai", { enabled: true, url: OLLAMA, model: "bad name; rm" })).status === 422);
  check("save with a model that isn't installed", (await req("PUT", "/api/settings/ai", { enabled: true, url: OLLAMA, model: "qwen2.5:7b" })).status === 200);
  r = await req("POST", "/api/ai", { kind: "ticket", id: t.id });
  check("a missing model says how to install it", r.status === 422 && /ollama pull qwen2\.5:7b/.test(r.json?.error ?? ""), r.json?.error);

  check("save the installed model", (await req("PUT", "/api/settings/ai", { enabled: true, url: OLLAMA, model: "llama3.2:latest" })).status === 200);
  r = await req("POST", "/api/ai", { kind: "ticket", id: t.id });
  check("drafts a ticket reply", r.status === 200 && r.json.text.startsWith("Hi Ada") && r.json.model === "llama3.2:latest");
  check("thinking text is removed", !r.json?.text.includes("hidden"));
  const p = prompts.at(-1) ?? "";
  check("the prompt has the ticket", p.includes("Laptop keeps freezing") && p.includes("Ada"));
  check("the prompt asks it not to mention passwords", /never ask for or mention passwords/i.test(p));

  const dev = (await req("GET", "/api/devices?pageSize=1")).json;
  const device = dev?.devices?.[0] ?? dev?.items?.[0];
  if (device) {
    r = await req("POST", "/api/ai", { kind: "device", id: device.id });
    check("summarises a PC", r.status === 200 && prompts.at(-1).includes(device.hostname));
    const alert = (await req("GET", `/api/alerts?deviceId=${device.id}&limit=1`)).json?.alerts?.[0];
    if (alert) {
      r = await req("POST", "/api/ai", { kind: "alert", id: alert.id });
      check("explains an alert", r.status === 200 && prompts.at(-1).includes(alert.title));
    } else console.log("SKIP  no alert to explain");
  } else console.log("SKIP  no device enrolled");

  check("unknown ids are 422", (await req("POST", "/api/ai", { kind: "device", id: "cl000000000000000000000000" })).status === 422);
  check("bad kinds are refused", (await req("POST", "/api/ai", { kind: "shell", id: t.id })).status === 422);
  const audit = await req("GET", "/audit?action=ai.ticket");
  check("AI use is in the audit log", audit.status === 200 && audit.text.includes("ai.ticket"));

  const page = await req("GET", `/tickets/${t.id}`);
  check("ticket page shows Draft a reply", page.text.includes("Draft a reply"));
  check("settings page shows the AI card", (await req("GET", "/settings")).text.includes("AI assistant"));

  await req("PUT", "/api/settings/ai", { enabled: false, url: OLLAMA, model: "llama3.2:latest" });
  check("ticket page hides it when off", !(await req("GET", `/tickets/${t.id}`)).text.includes("Draft a reply"));

  const before = prompts.length;
  await req("POST", "/api/auth/logout");
  cookie = "";
  check("signed-out users can't use it", (await req("POST", "/api/ai", { kind: "ticket", id: t.id })).status === 401 && prompts.length === before);

  fake.close();
  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

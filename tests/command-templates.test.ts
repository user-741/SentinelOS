import { describe, expect, it } from "vitest";
import { COMMAND_TEMPLATES } from "../prisma/command-templates";

const REQUIRED = [
  "get-computer-info", "get-disk-space", "get-processes", "get-services", "get-network-config",
  "test-dns", "test-connectivity", "get-installed-software", "get-uptime", "get-event-logs",
];

describe("PowerShell allowlist", () => {
  it("includes every required diagnostic template", () => {
    const keys = COMMAND_TEMPLATES.map((t) => t.key);
    for (const k of REQUIRED) expect(keys).toContain(k);
  });
  it("requires confirmation for every non read-only template", () => {
    for (const t of COMMAND_TEMPLATES) if (t.risk !== "READ_ONLY") expect(t.requiresConfirmation).toBe(true);
  });
  it("passes user input only through declared param() values", () => {
    for (const t of COMMAND_TEMPLATES) {
      for (const p of t.parameters) expect(t.script).toContain(`$${p.name}`);
      if (t.parameters.length) expect(t.script.startsWith("param(")).toBe(true);
    }
  });
  it("string parameter patterns reject shell metacharacters", () => {
    const evil = ["a;b", "a|b", "a`b", "$(x)", "a b", "a'b", 'a"b', "a&b", "a\nb"];
    for (const t of COMMAND_TEMPLATES)
      for (const p of t.parameters)
        if (p.type === "string") for (const e of evil) expect(new RegExp(p.pattern).test(e), `${t.key}.${p.name} accepted ${JSON.stringify(e)}`).toBe(false);
  });
  it("accepts ordinary values", () => {
    const dns = COMMAND_TEMPLATES.find((t) => t.key === "test-dns")!.parameters[0];
    expect(dns.type === "string" && new RegExp(dns.pattern).test("intranet.corp.example.com")).toBe(true);
  });
});

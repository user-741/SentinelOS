import { describe, expect, it } from "vitest";
import { COMMAND_TEMPLATES } from "../prisma/command-templates";
import { MORE_TEMPLATES } from "../prisma/command-templates-more";

const ALL = [...COMMAND_TEMPLATES, ...MORE_TEMPLATES];
const BACKGROUND = 300;

describe("approved commands (all)", () => {
  it("have unique keys", () => expect(new Set(ALL.map((t) => t.key)).size).toBe(ALL.length));
  it("need confirmation for everything that changes a PC", () => {
    for (const t of ALL) if (t.risk !== "READ_ONLY") expect(t.requiresConfirmation, t.key).toBe(true);
  });
  it("declare every parameter in param() and use it", () => {
    for (const t of MORE_TEMPLATES) {
      for (const p of t.parameters) {
        expect(t.script, `${t.key} uses $${p.name}`).toContain(`$${p.name}`);
        expect(t.script.startsWith("param("), `${t.key} starts with param()`).toBe(true);
      }
    }
  });
  it("have anchored parameter patterns that compile", () => {
    for (const t of ALL)
      for (const p of t.parameters)
        if (p.type === "string") {
          expect(() => new RegExp(p.pattern), `${t.key}.${p.name}`).not.toThrow();
          expect(p.pattern.startsWith("^") && p.pattern.endsWith("$"), `${t.key}.${p.name} is anchored`).toBe(true);
        }
  });
  it("only allow shell characters in parameters of background commands (which get parameters from a file, not a command line)", () => {
    const evil = ["a;b", "a|b", "a`b", "$(x)", "a&b", 'a"b'];
    for (const t of ALL)
      for (const p of t.parameters)
        if (p.type === "string" && evil.some((e) => new RegExp(p.pattern).test(e))) expect(t.timeoutSec, `${t.key}.${p.name} accepts shell characters`).toBeGreaterThanOrEqual(BACKGROUND);
  });
  it("never accept quotes, spaces or new lines in any parameter", () => {
    for (const t of ALL)
      for (const p of t.parameters)
        if (p.type === "string") for (const e of ["a b", "a'b", 'a"b', "a\nb"]) expect(new RegExp(p.pattern).test(e), `${t.key}.${p.name} accepted ${JSON.stringify(e)}`).toBe(false);
  });
  it("end background scripts with an explicit exit, so the PC reports the right result", () => {
    for (const t of MORE_TEMPLATES) if (t.timeoutSec >= BACKGROUND) expect(/\bexit 0\b/.test(t.script), `${t.key} has exit 0`).toBe(true);
  });
  it("contain no PowerShell backticks or leftover template placeholders", () => {
    for (const t of MORE_TEMPLATES) {
      expect(t.script.includes("`"), `${t.key} has a backtick`).toBe(false);
      expect(t.script.includes("${"), `${t.key} has an unfilled placeholder`).toBe(false);
    }
  });
  it("never stop on errors before reporting them (Write-Error continues)", () => {
    for (const t of MORE_TEMPLATES) for (const m of t.script.matchAll(/Write-Error(?! -ErrorAction Continue)/g)) expect(m, `${t.key} has a terminating Write-Error`).toBeNull();
  });
  it("keep winget output from being turned into fatal errors", () => {
    for (const t of MORE_TEMPLATES) if (t.script.includes("& $winget")) expect(t.script).toContain("$ErrorActionPreference = 'Continue'");
  });
});

describe("specific commands", () => {
  const get = (k: string) => MORE_TEMPLATES.find((t) => t.key === k)!;
  it("Windows updates never include feature upgrades", () => expect(get("install-windows-updates").script).toContain("$cats -contains 'Upgrades') { continue }"));
  it("MSI installs check the SHA-256 before running anything", () => {
    const s = get("install-msi").script;
    expect(s.indexOf("Get-FileHash")).toBeLessThan(s.indexOf("msiexec.exe"));
  });
  it("MSI links must be https", () => {
    const p = get("install-msi").parameters.find((x) => x.name === "Url")!;
    expect(p.type === "string" && new RegExp(p.pattern).test("https://example.org/app.msi?x=1&y=2")).toBe(true);
    expect(p.type === "string" && new RegExp(p.pattern).test("http://example.org/app.msi")).toBe(false);
    expect(p.type === "string" && new RegExp(p.pattern).test("file://c:/x.msi")).toBe(false);
  });
  it("Remote Desktop requires Network Level Authentication and refuses Windows Home", () => {
    const s = get("enable-remote-desktop").script;
    expect(s).toContain("UserAuthentication -Value 1");
    expect(s).toContain("-match 'Home'");
  });
  it("removing software is administrator-only", () => {
    for (const k of ["uninstall-winget-package", "uninstall-msi"]) expect(get(k).risk).toBe("DESTRUCTIVE");
  });
});

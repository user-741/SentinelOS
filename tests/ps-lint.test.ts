import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { lintPowerShell } from "../scripts/ps-lint.mjs";
import { ALL_TEMPLATES } from "../scripts/agent-manifest";

describe("PowerShell syntax check", () => {
  it("catches a missing bracket, like the 0.7.2 install.ps1 bug", () => {
    expect(lintPowerShell(`$ok = (($c.UploadString("x", (@{ a = 1 } | ConvertTo-Json)) | ConvertFrom-Json).valid -eq $true`)).not.toEqual([]);
    expect(lintPowerShell(`if ($a) { "b" `)).not.toEqual([]);
  });
  it("isn't fooled by brackets in strings, here-strings, comments and escapes", () => {
    const ok = [
      `Write-Host "a (b" 'c }' # d {`,
      `$x = "value: $($a.b(1))"`,
      `$h = @'\n( { [\n'@\n$y = 1`,
      `<# ( #> $z = 2`,
      "Write-Host `( done",
      `$q = 'it''s )'`,
    ];
    for (const s of ok) expect(lintPowerShell(s), s).toEqual([]);
  });
  for (const f of ["agent.ps1", "install.ps1", "uninstall.ps1"])
    it(`public/agent/${f} parses`, () => expect(lintPowerShell(fs.readFileSync(`public/agent/${f}`, "utf8"))).toEqual([]));
  it("every Windows command script parses", () => {
    const bad = ALL_TEMPLATES.filter((t) => (t.platforms ?? ["windows"]).includes("windows")).map((t) => [t.key, lintPowerShell(t.script)] as const).filter(([, p]) => p.length);
    expect(bad).toEqual([]);
  });
});

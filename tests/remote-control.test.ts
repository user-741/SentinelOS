import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { bannerName, signPass, verifyPass } from "@/lib/remote-token";
import { MORE_TEMPLATES } from "../prisma/command-templates-more";
import { REMOTE_HELPER_CS } from "../prisma/remote-helper";

const secret = "a".repeat(64);

describe("remote-control passes", () => {
  const exp = Date.now() + 60_000;
  it("are accepted for their own role only", () => {
    const t = signPass(secret, { s: "s1", d: "d1", r: "agent", e: exp });
    expect(verifyPass(secret, t, "agent")?.s).toBe("s1");
    expect(verifyPass(secret, t, "viewer")).toBeNull();
  });
  it("are refused when expired, forged or signed with another secret", () => {
    expect(verifyPass(secret, signPass(secret, { s: "s", d: "d", r: "viewer", e: Date.now() - 1 }), "viewer")).toBeNull();
    const t = signPass(secret, { s: "s", d: "d", r: "viewer", e: exp });
    const [body, mac] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), d: "other" })).toString("base64url");
    expect(verifyPass(secret, `${forged}.${mac}`, "viewer")).toBeNull();
    expect(verifyPass("b".repeat(64), t, "viewer")).toBeNull();
    expect(verifyPass(secret, "nonsense", "viewer")).toBeNull();
  });
  it("each have their own nonce, so the relay can let each one in once", () => {
    const a = verifyPass(secret, signPass(secret, { s: "s", d: "d", r: "agent", e: exp }), "agent");
    const b = verifyPass(secret, signPass(secret, { s: "s", d: "d", r: "agent", e: exp }), "agent");
    expect(a?.n).not.toBe(b?.n);
  });
  it("fit the session command's parameter rule", () => {
    const spec = MORE_TEMPLATES.find((t) => t.key === "remote-control-session")!.parameters as { name: string; pattern?: string }[];
    expect(new RegExp(spec.find((p) => p.name === "Token")!.pattern!).test(signPass(secret, { s: crypto.randomUUID(), d: "c".repeat(25), r: "agent", e: exp }))).toBe(true);
  });
});

describe("the banner name", () => {
  it("keeps names readable and safe for the PC", () => {
    expect(bannerName("Latif Naderi")).toBe("Latif_Naderi");
    expect(bannerName("Zoë O'Brien")).toBe("Zoe_OBrien");
    expect(bannerName("")).toBe("your_IT_team");
    expect(bannerName("<script>")).toBe("script");
  });
});

describe("the helper that runs on the PC", () => {
  const tpl = MORE_TEMPLATES.find((t) => t.key === "remote-control-session")!;
  it("is inside the signed session script, unchanged", () => {
    expect(tpl.script).toContain(REMOTE_HELPER_CS);
    expect(tpl.script).toContain("Your screen is being shared with");
  });
  it.skipIf(!fs.existsSync("/usr/bin/mcs"))("compiles as C# 5, as on Windows PowerShell 5.1", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rc-"));
    fs.writeFileSync(path.join(dir, "helper.cs"), REMOTE_HELPER_CS);
    const out = execFileSync("mcs", ["-langversion:5", "-target:library", "-warnaserror-", "-r:System.Windows.Forms.dll", "-r:System.Drawing.dll", `-out:${dir}/h.dll`, `${dir}/helper.cs`], { encoding: "utf8" });
    expect(out).not.toMatch(/error/i);
  });
});

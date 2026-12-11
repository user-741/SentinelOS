import { describe, expect, it } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { agentSigningProblems } from "../scripts/check-agent-signing";
import { canonical, checkSignatures, SIGNED_FILES, KEY_FILE } from "../scripts/agent-signing.mjs";

describe("agent release signatures", () => {
  it("the shipped agent files are signed and the approved-script list is current", () => {
    expect(agentSigningProblems()).toEqual([]);
  });

  it("a changed file, or a signature from another key, is caught", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sig-"));
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    fs.writeFileSync(path.join(dir, KEY_FILE), publicKey.export({ type: "spki", format: "pem" }));
    for (const f of SIGNED_FILES) {
      fs.writeFileSync(path.join(dir, f), `contents of ${f}\r\nline two\r\n`);
      fs.writeFileSync(path.join(dir, `${f}.sig`), sign("sha256", canonical(fs.readFileSync(path.join(dir, f))), privateKey).toString("base64"));
    }
    expect(checkSignatures(dir)).toEqual([]);
    // Line endings don't matter: a Windows checkout and a Unix checkout give the same result.
    fs.writeFileSync(path.join(dir, "agent.sh"), "contents of agent.sh\nline two\n");
    expect(checkSignatures(dir)).toEqual([]);
    fs.writeFileSync(path.join(dir, "agent.ps1"), "contents of agent.ps1\r\nline two; Invoke-Evil\r\n");
    expect(checkSignatures(dir)).toEqual(["agent.ps1 changed after it was signed"]);
    const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
    fs.writeFileSync(path.join(dir, "commands.json.sig"), sign("sha256", canonical(fs.readFileSync(path.join(dir, "commands.json"))), other.privateKey).toString("base64"));
    expect(checkSignatures(dir)).toContain("commands.json changed after it was signed");
  });
});

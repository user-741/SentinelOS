// Release signing for the agent. The agent only runs code signed with the SentinelOS release key:
// its own updates and every command script (through the signed list in commands.json). The private
// key stays on the release maintainer's computer and is never in this repository or on a console.
//
// Signatures cover the file with every carriage return removed, so Windows (CRLF) and Unix (LF)
// checkouts of the same file give the same signature. RSA 3072, PKCS #1 v1.5, SHA-256: what both
// PowerShell 5.1 (.NET Framework) and openssl can check without extra software.
import { createHash, createPublicKey, sign, verify } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const SIGNED_FILES = ["agent.ps1", "uninstall.ps1", "agent.sh", "commands.json"];
export const KEY_FILE = "release-key.pem";

export function canonical(buf) {
  return Buffer.from(buf.toString("utf8").replace(/\r/g, ""), "utf8");
}

export function sha256Hex(text) {
  return createHash("sha256").update(text.replace(/\r/g, ""), "utf8").digest("hex");
}

/** The list of approved command scripts: SHA-256 of each script and its parameter rules. */
export function buildCommandManifest(templates) {
  const commands = [...templates]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((t) => ({ key: t.key, platforms: t.platforms ?? ["windows"], script: sha256Hex(t.script), parameters: t.parameters ?? [] }));
  return JSON.stringify({ version: 1, commands }, null, 2) + "\n";
}

export function signFile(file, privateKeyPem) {
  return sign("sha256", canonical(fs.readFileSync(file)), privateKeyPem).toString("base64");
}

/** Problems with the signatures in an agent folder, as sentences. Empty when all are good. */
export function checkSignatures(agentDir) {
  const keyFile = path.join(agentDir, KEY_FILE);
  if (!fs.existsSync(keyFile)) return [`${KEY_FILE} is missing`];
  const key = createPublicKey(fs.readFileSync(keyFile));
  const problems = [];
  for (const f of SIGNED_FILES) {
    const file = path.join(agentDir, f);
    const sig = `${file}.sig`;
    if (!fs.existsSync(sig)) { problems.push(`${f} is not signed`); continue; }
    const ok = verify("sha256", canonical(fs.readFileSync(file)), key, Buffer.from(fs.readFileSync(sig, "utf8").trim(), "base64"));
    if (!ok) problems.push(`${f} changed after it was signed`);
  }
  return problems;
}

/** The release key as the agents embed it: .NET XML for PowerShell, PEM for bash. */
export function publicKeyForms(pem) {
  const jwk = createPublicKey(pem).export({ format: "jwk" });
  const b64 = (s) => Buffer.from(s, "base64url").toString("base64");
  return { xml: `<RSAKeyValue><Modulus>${b64(jwk.n)}</Modulus><Exponent>${b64(jwk.e)}</Exponent></RSAKeyValue>`, pem: createPublicKey(pem).export({ format: "pem", type: "spki" }).toString().trim() };
}

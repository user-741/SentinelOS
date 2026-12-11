// Signs the agent files with the release key. Run on the computer that holds the key:
//   node scripts/sign-agent.mjs <path to release-private-key.pem> [agent folder]
// Writes <file>.sig next to each file in SIGNED_FILES. See docs/SIGNING.md.
import fs from "node:fs";
import path from "node:path";
import { createPrivateKey, createPublicKey } from "node:crypto";
import { SIGNED_FILES, KEY_FILE, signFile, checkSignatures } from "./agent-signing.mjs";

const [keyPath, dir = "public/agent"] = process.argv.slice(2);
if (!keyPath) { console.error("Usage: node scripts/sign-agent.mjs <private key> [agent folder]"); process.exit(2); }
const priv = createPrivateKey(fs.readFileSync(keyPath));
const mine = createPublicKey(priv).export({ format: "pem", type: "spki" }).toString().trim();
const published = fs.readFileSync(path.join(dir, KEY_FILE), "utf8").trim();
if (mine !== published) { console.error(`This key doesn't match ${KEY_FILE}. Agents would refuse what it signs.`); process.exit(1); }
for (const f of SIGNED_FILES) fs.writeFileSync(path.join(dir, `${f}.sig`), signFile(path.join(dir, f), priv) + "\n");
const problems = checkSignatures(dir);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
console.log(`Signed ${SIGNED_FILES.join(", ")}`);

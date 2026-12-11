// Fails if the agent files aren't signed, or the list of approved scripts is out of date.
// Run by desktop/build.mjs before packaging, and by the unit tests.
import fs from "node:fs";
import { ALL_TEMPLATES } from "./agent-manifest";
import { buildCommandManifest, checkSignatures, publicKeyForms } from "./agent-signing.mjs";

export function agentSigningProblems(dir = "public/agent"): string[] {
  const problems: string[] = [];
  const manifest = buildCommandManifest(ALL_TEMPLATES);
  if (fs.readFileSync(`${dir}/commands.json`, "utf8").replace(/\r/g, "") !== manifest) problems.push("commands.json is out of date: run npx tsx scripts/agent-manifest.ts, then sign it");
  problems.push(...checkSignatures(dir));
  const keys = publicKeyForms(fs.readFileSync(`${dir}/release-key.pem`, "utf8"));
  if (!fs.readFileSync(`${dir}/agent.ps1`, "utf8").includes(`$ReleaseKey = '${keys.xml}'`)) problems.push("agent.ps1 has a different release key from release-key.pem");
  if (!fs.readFileSync(`${dir}/agent.sh`, "utf8").replace(/\r/g, "").includes(`RELEASE_KEY='${keys.pem}'`)) problems.push("agent.sh has a different release key from release-key.pem");
  return problems;
}

if (process.argv[1]?.endsWith("check-agent-signing.ts")) {
  const problems = agentSigningProblems();
  if (problems.length) {
    console.error(`The agent isn't ready to ship:\n- ${problems.join("\n- ")}\nSee docs/SIGNING.md.`);
    process.exit(1);
  }
  console.log("Agent signatures and the list of approved scripts are in order.");
}

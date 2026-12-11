// Writes public/agent/commands.json, the list of approved command scripts, from the templates.
// Run after changing a template: npx tsx scripts/agent-manifest.ts. Then sign it (docs/SIGNING.md).
import fs from "node:fs";
import { COMMAND_TEMPLATES } from "../prisma/command-templates";
import { MORE_TEMPLATES } from "../prisma/command-templates-more";
import { FIX_TEMPLATES } from "../prisma/command-templates-fixes";
import { PROTECT_TEMPLATES } from "../prisma/command-templates-protect";
import { UNIX_TEMPLATES } from "../prisma/command-templates-unix";
import { buildCommandManifest } from "./agent-signing.mjs";

export const ALL_TEMPLATES = [...COMMAND_TEMPLATES, ...MORE_TEMPLATES, ...FIX_TEMPLATES, ...PROTECT_TEMPLATES, ...UNIX_TEMPLATES];

if (process.argv[1]?.endsWith("agent-manifest.ts")) {
  fs.writeFileSync("public/agent/commands.json", buildCommandManifest(ALL_TEMPLATES));
  console.log(`Wrote public/agent/commands.json (${ALL_TEMPLATES.length} scripts)`);
}

// Prepares everything the desktop app ships with, then bundles the main process.
// Run `npm run build` (Next.js standalone) first. Usage: node desktop/build.mjs [win32|linux] [x64]
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const platform = process.argv[2] ?? process.platform;
const arch = process.argv[3] ?? "x64";
const stage = path.join(here, "stage");
const cp = (from, to) => fs.cpSync(from, to, { recursive: true, dereference: true });

const standalone = path.join(root, ".next", "standalone");
if (!fs.existsSync(path.join(standalone, "server.js"))) throw new Error("Run `npm run build` first (Next.js standalone output is missing).");
// Refuse to package an agent that isn't signed with the release key, or an out-of-date list of
// approved scripts: agents would refuse the update or every command. See docs/SIGNING.md.
execFileSync(process.execPath, [path.join(root, "node_modules", "tsx", "dist", "cli.mjs"), path.join(root, "scripts", "check-agent-signing.ts")], { cwd: root, stdio: "inherit" });
// Refuse to package a server built from older code: 0.7.0 once shipped a server that still said 0.6.0.
{
  const built = fs.statSync(path.join(root, ".next", "BUILD_ID")).mtimeMs;
  let newest = { file: "", t: 0 };
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== "generated" && e.name !== "node_modules") walk(f);
      } else {
        const t = fs.statSync(f).mtimeMs;
        if (t > newest.t) newest = { file: f, t };
      }
    }
  };
  for (const d of ["src", "public", "prisma"]) walk(path.join(root, d));
  for (const f of ["package.json", "next.config.ts"]) {
    const t = fs.statSync(path.join(root, f)).mtimeMs;
    if (t > newest.t) newest = { file: path.join(root, f), t };
  }
  if (newest.t > built + 1000) throw new Error(`${path.relative(root, newest.file)} changed after the last \`npm run build\`. Run it again first, so the app ships the current code.`);
  const version = /APP_VERSION = "([^"]+)"/.exec(fs.readFileSync(path.join(root, "src", "lib", "version.ts"), "utf8"))?.[1];
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
  if (version !== pkg) throw new Error(`src/lib/version.ts says ${version} but package.json says ${pkg}. Make them match.`);
}
const pgsql = path.join(here, "vendor", `pgsql-${platform}-${arch}`);
if (!fs.existsSync(pgsql)) throw new Error(`PostgreSQL binaries missing. Run: node desktop/scripts/fetch-postgres.mjs ${platform} ${arch}`);

console.log("Staging server, database and licences…");
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
cp(standalone, path.join(stage, "server"));
cp(path.join(root, ".next", "static"), path.join(stage, "server", ".next", "static"));
cp(path.join(root, "public"), path.join(stage, "server", "public"));
fs.copyFileSync(path.join(here, "src", "server-start.cjs"), path.join(stage, "server", "sentinel-start.cjs"));
// Never ship local environment files or build caches.
for (const f of fs.readdirSync(path.join(stage, "server"))) if (f.startsWith(".env")) fs.rmSync(path.join(stage, "server", f), { force: true });
fs.rmSync(path.join(stage, "server", ".next", "cache"), { recursive: true, force: true });
// Not used at runtime (no next/image optimisation, config is precompiled) and partly Linux-only.
for (const m of ["sharp", "@img", "typescript"]) fs.rmSync(path.join(stage, "server", "node_modules", m), { recursive: true, force: true });
cp(pgsql, path.join(stage, "pgsql"));
cp(path.join(root, "prisma", "migrations"), path.join(stage, "migrations"));
fs.copyFileSync(path.join(root, "LICENSE"), path.join(stage, "LICENSE.txt"));
fs.copyFileSync(path.join(root, "THIRD_PARTY_NOTICES.md"), path.join(stage, "THIRD_PARTY_NOTICES.md"));
fs.copyFileSync(path.join(root, "node_modules", "@fontsource", "ibm-plex-sans", "LICENSE"), path.join(stage, "OFL-IBM-Plex.txt"));

console.log("Bundling the main process…");
await build({
  entryPoints: [path.join(here, "src", "main.ts")],
  outfile: path.join(here, "app", "main.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["electron", "pg-native", "bufferutil", "utf-8-validate"],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  legalComments: "linked",
  logLevel: "warning",
});

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const appPkg = JSON.parse(fs.readFileSync(path.join(here, "app", "package.json"), "utf8"));
appPkg.version = pkg.version;
fs.writeFileSync(path.join(here, "app", "package.json"), JSON.stringify(appPkg, null, 2) + "\n");
const buildPkg = JSON.parse(fs.readFileSync(path.join(here, "package.json"), "utf8"));
buildPkg.version = pkg.version;
fs.writeFileSync(path.join(here, "package.json"), JSON.stringify(buildPkg, null, 2) + "\n");
console.log(`Desktop app staged for ${platform}-${arch} (version ${pkg.version}).`);

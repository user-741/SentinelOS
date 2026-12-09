// Downloads the PostgreSQL binaries bundled with the desktop app (from the
// @embedded-postgres npm packages, PostgreSQL License) into desktop/vendor.
// Usage: node desktop/scripts/fetch-postgres.mjs [win32|linux|darwin] [x64|arm64]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PG_PACKAGE_VERSION = "18.7.0-beta.19";
const here = path.dirname(fileURLToPath(import.meta.url));
const vendor = path.resolve(here, "..", "vendor");
const platform = process.argv[2] ?? process.platform;
const arch = process.argv[3] ?? "x64";
const name = { win32: "windows", linux: "linux", darwin: "darwin" }[platform];
if (!name) throw new Error(`Unsupported platform ${platform}`);
const pkg = `@embedded-postgres/${name}-${arch}@${PG_PACKAGE_VERSION}`;
const dest = path.join(vendor, `pgsql-${platform}-${arch}`);

if (fs.existsSync(path.join(dest, "bin"))) {
  console.log(`PostgreSQL for ${platform}-${arch} already present in ${dest}`);
  process.exit(0);
}
fs.mkdirSync(vendor, { recursive: true });
const tmp = fs.mkdtempSync(path.join(vendor, ".dl-"));
console.log(`Downloading ${pkg}…`);
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const file = execFileSync(npm, ["pack", pkg, "--silent"], { cwd: tmp, shell: process.platform === "win32" }).toString().trim().split("\n").pop();
execFileSync("tar", ["-xzf", file], { cwd: tmp });
// Library aliases are shipped as a manifest; materialise them as plain copies so the
// folder survives packaging and copying on any file system.
const manifest = path.join(tmp, "package", "native", "pg-symlinks.json");
if (fs.existsSync(manifest)) {
  for (const { source, target } of JSON.parse(fs.readFileSync(manifest, "utf8"))) {
    const src = path.join(tmp, "package", source);
    const dst = path.join(tmp, "package", target);
    if (!fs.existsSync(dst) && fs.existsSync(src)) fs.copyFileSync(src, dst);
  }
  fs.rmSync(manifest);
}
fs.rmSync(dest, { recursive: true, force: true });
fs.renameSync(path.join(tmp, "package", "native"), dest);
fs.rmSync(tmp, { recursive: true, force: true });
// Development headers are not needed at runtime.
fs.rmSync(path.join(dest, "include"), { recursive: true, force: true });
console.log(`PostgreSQL ready in ${dest}`);

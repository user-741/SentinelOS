// Builds dist/SentinelOS-Setup-<version>.exe from dist/win-unpacked without Wine:
//  1. sets the icon and version details on SentinelOS.exe with resedit (pure JavaScript),
//  2. compiles installer/sentinelos.nsi with the Linux (or Windows) build of makensis.
// Run after: node build.mjs win32 x64 && npx electron-builder --projectDir desktop --win dir --x64
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as ResEdit from "resedit";
import * as PELibrary from "pe-library";

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(here, "package.json"), "utf8"));
const version = pkg.version;
const src = path.join(here, "dist", "win-unpacked");
const exe = path.join(src, "SentinelOS.exe");
const icon = path.join(here, "build", "icon.ico");
const out = path.join(here, "dist", `SentinelOS-Setup-${version}.exe`);
if (!fs.existsSync(exe)) throw new Error(`Missing ${exe}. Build the Windows app folder first.`);

// 1. Icon and version information
const data = fs.readFileSync(exe);
const pe = PELibrary.NtExecutable.from(data, { ignoreCert: true });
const res = PELibrary.NtExecutableResource.from(pe);
const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icon));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const groupId = groups.length ? groups[0].id : 1;
const lang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, groupId, lang, ico.icons.map((i) => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0] ?? ResEdit.Resource.VersionInfo.createEmpty();
const [ma, mi, pa] = version.split(".").map(Number);
vi.setFileVersion(ma, mi, pa, 0, 1033);
vi.setProductVersion(ma, mi, pa, 0, 1033);
vi.setStringValues({ lang: 1033, codepage: 1200 }, {
  ProductName: "SentinelOS",
  FileDescription: "SentinelOS",
  CompanyName: "Latif Naderi",
  LegalCopyright: "Copyright (c) 2026 Latif Naderi. MIT License.",
  OriginalFilename: "SentinelOS.exe",
  InternalName: "SentinelOS",
  FileVersion: version,
  ProductVersion: version,
});
vi.outputToResourceEntries(res.entries);
res.outputResource(pe);
fs.writeFileSync(exe, Buffer.from(pe.generate()));
console.log("Set icon and version on SentinelOS.exe");

// Optional code signing. Set SIGN_PFX (path to a .pfx code-signing certificate) and SIGN_PASSWORD.
// Uses signtool on Windows or osslsigncode elsewhere. Without them the files are unsigned and
// Windows SmartScreen shows "Windows protected your PC" until the app builds a reputation.
function sign(file) {
  if (!process.env.SIGN_PFX) return false;
  const ts = process.env.SIGN_TIMESTAMP_URL ?? "http://timestamp.digicert.com";
  if (process.platform === "win32")
    execFileSync("signtool", ["sign", "/f", process.env.SIGN_PFX, "/p", process.env.SIGN_PASSWORD ?? "", "/fd", "sha256", "/tr", ts, "/td", "sha256", file], { stdio: "inherit" });
  else {
    const tmp = `${file}.signed`;
    execFileSync("osslsigncode", ["sign", "-pkcs12", process.env.SIGN_PFX, "-pass", process.env.SIGN_PASSWORD ?? "", "-h", "sha256", "-ts", ts, "-n", "SentinelOS", "-in", file, "-out", tmp], { stdio: "inherit" });
    fs.renameSync(tmp, file);
  }
  console.log(`Signed ${path.basename(file)}`);
  return true;
}
sign(exe);

// 2. Installer
// electron-builder downloads (and checksums) the same NSIS build it uses itself.
const { createRequire } = await import("node:module");
const require = createRequire(path.join(here, "..", "package.json"));
const { getMakeNsisPath } = require("app-builder-lib/out/toolsets/windows.js");
const nsis = await getMakeNsisPath(null);
const makensis = nsis.path;
const license = path.join(here, "..", "LICENSE");
const args = [`-DVERSION=${version}`, `-DSRC=${src}`, `-DOUT=${out}`, `-DICON=${icon}`, `-DLICENSE_FILE=${license}`, "-V2", path.join(here, "installer", "sentinelos.nsi")];
execFileSync(makensis, args, { stdio: "inherit", env: { ...process.env, ...(nsis.env ?? {}) } });
if (!sign(out)) console.log("Not signed (set SIGN_PFX and SIGN_PASSWORD to sign).");
console.log(`Built ${path.relative(process.cwd(), out)} (${(fs.statSync(out).size / 1024 / 1024).toFixed(0)} MB)`);

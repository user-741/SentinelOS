// Renders the SentinelOS shield icon to PNG and a multi-size Windows .ico.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#0f1218"/><g transform="translate(56 56) scale(12.5)"><path d="M16 4l11 4.3v8.3c0 6.8-4.6 12.2-11 14.3C9.6 28.8 5 23.4 5 16.6V8.3L16 4z" fill="none" stroke="#3b8cf0" stroke-width="2.2" stroke-linejoin="round"/><path d="M10.8 16.4l3.6 3.6 6.8-7.4" fill="none" stroke="#3b8cf0" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`);

const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = await Promise.all(sizes.map((s) => sharp(svg).resize(s, s).png().toBuffer()));
// ICO container with PNG-compressed images (supported since Windows Vista).
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((s, i) => {
  const e = 6 + i * 16;
  header.writeUInt8(s >= 256 ? 0 : s, e);
  header.writeUInt8(s >= 256 ? 0 : s, e + 1);
  header.writeUInt16LE(1, e + 4);
  header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(pngs[i].length, e + 8);
  header.writeUInt32LE(offset, e + 12);
  offset += pngs[i].length;
});
fs.writeFileSync(path.join(root, "build", "icon.ico"), Buffer.concat([header, ...pngs]));
await sharp(svg).resize(512, 512).png().toFile(path.join(root, "build", "icon.png"));
await sharp(svg).resize(256, 256).png().toFile(path.join(root, "app", "icon.png"));
console.log("Icons written to desktop/build and desktop/app");

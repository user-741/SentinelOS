// Renders the SentinelOS mark (desktop/brand) to every icon the app and installer use:
// the multi-size Windows .ico, the window and tray icons, and the web app icons.
// Small sizes use hand-drawn versions so the lines stay sharp at 16 and 32 pixels.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const brand = (f) => fs.readFileSync(path.join(root, "brand", f));
const big = brand("mark.svg");
const small = { 16: brand("mark-16.svg"), 32: brand("mark-32.svg") };
const render = (s, svg) => sharp(svg ?? (s <= 16 ? small[16] : s <= 32 ? small[32] : big), { density: 72 * Math.max(1, s / 16) }).resize(s, s).png().toBuffer();

// Windows .ico with PNG images (supported since Windows Vista).
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const pngs = await Promise.all(sizes.map((s) => render(s)));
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
fs.mkdirSync(path.join(root, "build"), { recursive: true });
fs.writeFileSync(path.join(root, "build", "icon.ico"), Buffer.concat([header, ...pngs]));
fs.writeFileSync(path.join(root, "build", "icon.png"), await render(512));

// Window icon and tray icons (Electron picks tray@2x.png on high-DPI screens).
const appDir = path.join(root, "app");
fs.mkdirSync(appDir, { recursive: true });
fs.writeFileSync(path.join(appDir, "icon.png"), await render(256));
fs.writeFileSync(path.join(appDir, "tray.png"), await render(16));
fs.writeFileSync(path.join(appDir, "tray@2x.png"), await render(32));

// Web app icons.
const pub = path.join(root, "..", "public", "icons");
fs.mkdirSync(pub, { recursive: true });
fs.writeFileSync(path.join(pub, "icon-192.png"), await render(192));
fs.writeFileSync(path.join(pub, "icon-512.png"), await render(512));
fs.writeFileSync(path.join(pub, "apple-touch-icon.png"), await render(180));
fs.writeFileSync(path.join(pub, "maskable-512.png"), await render(512, brand("maskable.svg")));

console.log("Icons written to desktop/build, desktop/app and public/icons");

// Installer artwork: the side panel on the welcome and finish pages (164 x 314) and the
// header on the other pages (150 x 57). NSIS needs 24-bit BMP files.
async function bmp(file, width, height, svg) {
  const { data } = await sharp(Buffer.from(svg)).resize(width, height).flatten({ background: "#ffffff" }).raw().toBuffer({ resolveWithObject: true });
  const row = Math.ceil((width * 3) / 4) * 4;
  const out = Buffer.alloc(54 + row * height);
  out.write("BM", 0);
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(row * height, 34);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const s = ((height - 1 - y) * width + x) * 3;
      const d = 54 + y * row + x * 3;
      out[d] = data[s + 2];
      out[d + 1] = data[s + 1];
      out[d + 2] = data[s];
    }
  fs.writeFileSync(file, out);
}
const markGroup = (x, y, size) => `<g transform="translate(${x} ${y}) scale(${size / 64})"><path d="M14.5 30.5V14.5h16M49.5 33.5v16h-16" fill="none" stroke="#FFFFFF" stroke-width="7"/><rect x="26.5" y="26.5" width="11" height="11" fill="#F0A429"/></g>`;
const font = `font-family="Segoe UI, Arial, sans-serif"`;
await bmp(
  path.join(root, "installer", "welcome.bmp"),
  164,
  314,
  `<svg xmlns="http://www.w3.org/2000/svg" width="164" height="314"><rect width="164" height="314" fill="#14243F"/>${markGroup(18, 22, 56)}<text x="22" y="270" fill="#FFFFFF" font-size="17" font-weight="600" ${font}>SentinelOS</text><text x="22" y="290" fill="#A9B4C6" font-size="10.5" ${font}>IT monitoring and support</text></svg>`
);
await bmp(
  path.join(root, "installer", "header.bmp"),
  150,
  57,
  `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="57"><rect width="150" height="57" fill="#FFFFFF"/><rect x="104" y="10" width="37" height="37" rx="7.5" fill="#14243F"/>${markGroup(104, 10, 37)}</svg>`
);
console.log("Installer artwork written to desktop/installer");

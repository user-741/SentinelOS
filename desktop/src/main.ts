/**
 * SentinelOS desktop application (Electron main process).
 *
 * Start-up sequence:
 *   1. Start the bundled PostgreSQL (private to this user, 127.0.0.1 only).
 *   2. Create the database and apply migrations, then seed roles, alert rules and the command allowlist.
 *   3. Start the SentinelOS server (Next.js standalone build) on a free local port.
 *   4. Show the console in a native window. The first run opens the "Create administrator" screen.
 * On quit, the server and database are shut down cleanly.
 */
import { app, BrowserWindow, dialog, Menu, nativeTheme, safeStorage, shell, type MenuItemConstructorOptions } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client.ts";
import { seedBase } from "../../prisma/seed-core.ts";
import { runDemoSeed } from "../../scripts/demo-seed.ts";
import { simulateStep } from "../../scripts/demo-simulate.ts";
import { clearSimulated } from "../../scripts/demo-clear.ts";
import { freePort, prepareDatabase, startPostgres, type PgHandle } from "./postgres.ts";

const APP_NAME = "SentinelOS";
const DB_NAME = "sentinelos";
const REPO_URL = "https://github.com/user-741/SentinelOS";
const here = path.dirname(fileURLToPath(import.meta.url));

app.setName(APP_NAME);
if (process.platform === "win32") app.setAppUserModelId("io.github.user741.sentinelos");
nativeTheme.themeSource = "dark";

// Packaged: resources/<x>. Development: desktop/stage/<x> (prepared by desktop/build.mjs).
const resources = app.isPackaged ? process.resourcesPath : path.resolve(here, "..", "stage");
const paths = {
  server: path.join(resources, "server"),
  pgsql: path.join(resources, "pgsql", "bin"),
  migrations: path.join(resources, "migrations"),
  license: path.join(resources, "LICENSE.txt"),
  notices: path.join(resources, "THIRD_PARTY_NOTICES.md"),
  splash: path.join(here, "splash.html"),
  icon: path.join(here, "icon.png"),
};
const dataDir = path.join(app.getPath("userData"), "data");
const logDir = path.join(app.getPath("userData"), "logs");

let win: BrowserWindow | null = null;
let pgHandle: PgHandle | null = null;
let server: ChildProcess | null = null;
let prisma: PrismaClient | null = null;
let serverUrl = "";
let simTimer: NodeJS.Timeout | null = null;
let shuttingDown = false;

/* ---------- logging ---------- */

fs.mkdirSync(logDir, { recursive: true });
const mainLog = fs.createWriteStream(path.join(logDir, "main.log"), { flags: "a" });
function log(msg: string) {
  const line = `${new Date().toISOString()} ${msg}`;
  mainLog.write(line + "\n");
  if (!app.isPackaged) console.log(line);
}
function status(msg: string) {
  log(msg);
  win?.webContents.executeJavaScript(`window.setStatus && window.setStatus(${JSON.stringify(msg)})`).catch(() => {});
}

/* ---------- single instance ---------- */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(boot).catch(fatal);
}

/* ---------- secrets at rest ---------- */

const encrypt = (plain: string) => (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(plain) : Buffer.from("plain:" + plain, "utf8"));
const decrypt = (data: Buffer) => {
  const s = data.toString("utf8");
  if (s.startsWith("plain:")) return s.slice(6);
  return safeStorage.decryptString(data);
};

/* ---------- start-up ---------- */

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    title: APP_NAME,
    backgroundColor: "#0f1218",
    icon: fs.existsSync(paths.icon) ? paths.icon : undefined,
    autoHideMenuBar: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.once("ready-to-show", () => win?.show());
  win.on("closed", () => (win = null));
  // Windows log-off or shutdown: stop the server and database cleanly.
  win.on("session-end", () => app.quit());

  // Keep the window on the local console; anything else opens in the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    const ok = url.startsWith("file:") || (serverUrl && url.startsWith(serverUrl));
    if (!ok) {
      e.preventDefault();
      if (/^https:\/\//.test(url)) shell.openExternal(url);
    }
  });
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  return win.loadFile(paths.splash);
}

async function boot() {
  log(`Starting ${APP_NAME} ${app.getVersion()} (${process.platform}, Electron ${process.versions.electron})`);
  buildMenu();
  await createWindow();

  pgHandle = await startPostgres({ binDir: paths.pgsql, dataDir, logDir, encrypt, decrypt }, status);
  await prepareDatabase(pgHandle, DB_NAME, paths.migrations, status);
  const dbUrl = pgHandle.url(DB_NAME);

  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl }) });
  status("Preparing roles and policies…");
  await seedBase(prisma);

  status("Starting the SentinelOS console…");
  const port = await freePort(47310);
  serverUrl = `http://127.0.0.1:${port}`;
  const serverLog = fs.createWriteStream(path.join(logDir, "server.log"), { flags: "a" });
  server = spawn(process.execPath, [path.join(paths.server, "server.js")], {
    cwd: paths.server,
    windowsHide: true,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      DATABASE_URL: dbUrl,
      DEMO_MODE: "true",
      COOKIE_SECURE: "false",
      SESSION_TTL_HOURS: "12",
      SESSION_IDLE_MINUTES: "240",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });
  server.stdout?.pipe(serverLog);
  server.stderr?.pipe(serverLog);
  server.on("exit", (code) => {
    log(`Server exited with code ${code}`);
    if (!shuttingDown) fatal(new Error(`The SentinelOS server stopped unexpectedly (code ${code}).`));
  });

  await waitForHealth(`${serverUrl}/api/health`, 60_000);
  log(`Console ready at ${serverUrl}`);
  buildMenu();
  await win?.loadURL(serverUrl);
}

async function waitForHealth(url: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("The SentinelOS server did not start in time.");
}

/* ---------- demo controls ---------- */

async function loadDemo() {
  if (!prisma || !win) return;
  const { response } = await dialog.showMessageBox(win, {
    type: "question",
    buttons: ["Load demo data", "Cancel"],
    defaultId: 0,
    cancelId: 1,
    title: "Load demo environment",
    message: "Create 14 simulated Windows devices with 7 days of history?",
    detail: "Simulated devices are clearly labelled and only appear when you switch to the Simulated environment in the top bar. Your real data is never touched. Any previous demo data is replaced.",
  });
  if (response !== 0) return;
  try {
    await runDemoSeed(prisma, log);
    setSimulator(true);
    await dialog.showMessageBox(win, { type: "info", title: "Demo ready", message: "Demo environment loaded.", detail: "Click Simulated in the top bar to see the demo devices. The live simulator is on (Demo menu)." });
    win.webContents.reload();
  } catch (e) {
    dialog.showErrorBox("Could not load demo data", String(e));
  }
}

async function clearDemo() {
  if (!prisma || !win) return;
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    buttons: ["Remove demo data", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    title: "Remove demo data",
    message: "Remove all simulated devices, alerts and tickets?",
    detail: "Only records marked as simulated are removed. Real devices, users and the audit log are kept.",
  });
  if (response !== 0) return;
  setSimulator(false);
  const n = await clearSimulated(prisma);
  await prisma.auditLog.create({ data: { action: "demo.clear", actorEmail: "desktop", success: true, details: { devices: n } } });
  win.webContents.reload();
}

function setSimulator(on: boolean) {
  if (simTimer) clearInterval(simTimer);
  simTimer = null;
  if (on && prisma) {
    const tick = () => prisma && simulateStep(prisma).catch((e) => log(`simulator error: ${String(e)}`));
    tick();
    simTimer = setInterval(tick, 15_000);
  }
  buildMenu();
}

/* ---------- menu ---------- */

function buildMenu() {
  const ready = !!serverUrl;
  const template: MenuItemConstructorOptions[] = [
    {
      label: "File",
      submenu: [
        { label: "Open in Web Browser", enabled: ready, click: () => shell.openExternal(serverUrl) },
        { label: "Open Data Folder", click: () => shell.openPath(app.getPath("userData")) },
        { label: "Open Logs Folder", click: () => shell.openPath(logDir) },
        { type: "separator" },
        { role: "quit", label: "Exit" },
      ],
    },
    { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(app.isPackaged ? [] : ([{ role: "toggleDevTools" }] as MenuItemConstructorOptions[])),
      ],
    },
    {
      label: "Demo",
      submenu: [
        { label: "Load Demo Environment…", enabled: ready, click: loadDemo },
        { label: "Live Simulator", type: "checkbox", checked: !!simTimer, enabled: ready, click: (item) => setSimulator(item.checked) },
        { type: "separator" },
        { label: "Remove Demo Data…", enabled: ready, click: clearDemo },
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "About SentinelOS",
          click: () =>
            dialog.showMessageBox({
              type: "info",
              title: "About SentinelOS",
              message: `SentinelOS ${app.getVersion()}`,
              detail: `Endpoint monitoring and remote IT support for Windows fleets.\n\nCopyright © 2026 Latif Naderi\nReleased under the MIT License.\n\nElectron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node.js ${process.versions.node}\nData folder: ${app.getPath("userData")}`,
              icon: fs.existsSync(paths.icon) ? paths.icon : undefined,
            }),
        },
        { label: "View License", click: () => shell.openPath(paths.license) },
        { label: "Third-Party Notices", click: () => shell.openPath(paths.notices) },
        { type: "separator" },
        { label: "Project on GitHub", click: () => shell.openExternal(REPO_URL) },
        { label: "Report an Issue", click: () => shell.openExternal(`${REPO_URL}/issues`) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------- shutdown & errors ---------- */

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  log("Shutting down…");
  if (simTimer) clearInterval(simTimer);
  try {
    server?.kill();
  } catch {
    /* already gone */
  }
  await prisma?.$disconnect().catch(() => {});
  await pgHandle?.stop();
  log("Stopped cleanly.");
}

app.on("before-quit", (e) => {
  if (shuttingDown) return;
  e.preventDefault();
  shutdown().finally(() => app.exit(0));
});
app.on("window-all-closed", () => {
  log("All windows closed, quitting");
  app.quit();
});
// Termination signals take the same clean path as Exit (Windows log-off is handled on the window).
for (const sig of ["SIGTERM", "SIGINT"] as const)
  process.on(sig, () => {
    log(`Received ${sig}, quitting`);
    app.quit();
  });

function fatal(err: unknown) {
  log(`FATAL: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  if (shuttingDown) return;
  const choice = dialog.showMessageBoxSync({
    type: "error",
    title: "SentinelOS could not start",
    message: "SentinelOS ran into a problem and needs to close.",
    detail: `${err instanceof Error ? err.message : String(err)}\n\nDetails are in the logs folder:\n${logDir}`,
    buttons: ["Open Logs Folder", "Close"],
    defaultId: 1,
  });
  if (choice === 0) shell.openPath(logDir);
  shutdown().finally(() => app.exit(1));
}

process.on("uncaughtException", fatal);
process.on("unhandledRejection", fatal);

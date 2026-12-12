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
import { app, BrowserWindow, clipboard, dialog, Menu, nativeImage, nativeTheme, Notification, safeStorage, shell, Tray, type MenuItemConstructorOptions } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client.ts";
import { seedBase } from "../../prisma/seed-core.ts";
import { freePort, prepareDatabase, startPostgres, type PgHandle } from "./postgres.ts";
import { startGateway, type GatewayInfo } from "./gateway.ts";
import { startPortal, type PortalInfo } from "./portal.ts";
import { startRemoteRelay } from "./remote-relay.ts";
import { startRelayLink, normaliseRelayUrl, type RelayState } from "./relay-link.ts";
import { backup, restore } from "./backup.ts";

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
  tray: path.join(here, "tray.png"),
};
const dataDir = path.join(app.getPath("userData"), "data");
const logDir = path.join(app.getPath("userData"), "logs");

let win: BrowserWindow | null = null;
let pgHandle: PgHandle | null = null;
let server: ChildProcess | null = null;
let prisma: PrismaClient | null = null;
let serverUrl = "";
/** The console's addresses on this computer. */
const consoleOrigins = () => (serverUrl ? [serverUrl, serverUrl.replace("127.0.0.1", "localhost")] : []);
let gateway: GatewayInfo | null = null;
let portal: PortalInfo | null = null;
let relay: Awaited<ReturnType<typeof startRemoteRelay>> | null = null;
let relayLink: ReturnType<typeof startRelayLink> | null = null;
/** Signs remote-control passes; new at every start, shared only with this app's own server. */
const remoteSecret = randomBytes(32).toString("hex");
let tray: Tray | null = null;
let trayHintShown = false;
let quitting = false;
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
  app.on("second-instance", () => showWindow());
  app.whenReady().then(boot).catch(fatal);
}

/* ---------- secrets at rest ---------- */

const encrypt = (plain: string) => (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(plain) : Buffer.from("plain:" + plain, "utf8"));
const decrypt = (data: Buffer) => {
  const s = data.toString("utf8");
  if (s.startsWith("plain:")) return s.slice(6);
  return safeStorage.decryptString(data);
};

/** Key the console uses to encrypt secrets it stores in the database (two-step sign-in). Kept with DPAPI. */
function dataKey() {
  const file = path.join(dataDir, "data-key.bin");
  if (fs.existsSync(file)) return decrypt(fs.readFileSync(file));
  const key = randomBytes(32).toString("base64");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, encrypt(key), { mode: 0o600 });
  return key;
}

/* ---------- start-up ---------- */

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    title: APP_NAME,
    backgroundColor: "#14243F",
    icon: fs.existsSync(paths.icon) ? paths.icon : undefined,
    autoHideMenuBar: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  // Remote Desktop files from the console open straight in Remote Desktop Connection.
  win.webContents.session.on("will-download", (_e, item) => {
    if (!item.getFilename().toLowerCase().endsWith(".rdp")) return;
    const file = path.join(app.getPath("temp"), `sentinelos-${Date.now()}-${path.basename(item.getFilename())}`);
    item.setSavePath(file);
    item.once("done", (_ev, state) => {
      if (state !== "completed") return;
      void shell.openPath(file).then((err) => err && log(`Could not open Remote Desktop file: ${err}`));
      // mstsc reads the file when it starts; tidy it up afterwards.
      setTimeout(() => fs.rmSync(file, { force: true }), 120_000).unref();
    });
  });
  win.once("ready-to-show", () => {
    if (!process.argv.includes("--hidden")) win?.show();
  });
  // Closing the window keeps SentinelOS running in the tray, so computers can keep checking in.
  win.on("close", (e) => {
    if (quitting || !tray) return;
    e.preventDefault();
    win?.hide();
    if (!trayHintShown && Notification.isSupported()) {
      trayHintShown = true;
      new Notification({ title: "SentinelOS is still running", body: "Computers keep checking in. Open it from the icon in the system tray, or right-click the icon to quit." }).show();
    }
  });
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
  // Refuse every browser permission except copying text, and only for the local console.
  // The console can show as 127.0.0.1 or localhost (its own redirects use localhost): both are this app.
  const fromConsole = (origin: string) => !!serverUrl && consoleOrigins().some((o) => origin === o || origin.startsWith(`${o}/`));
  win.webContents.session.setPermissionRequestHandler((wc, perm, cb) => cb(perm === "clipboard-sanitized-write" && fromConsole(wc.getURL())));
  win.webContents.session.setPermissionCheckHandler((_wc, perm, origin) => perm === "clipboard-sanitized-write" && fromConsole(origin));
  return win.loadFile(paths.splash);
}

async function boot() {
  log(`Starting ${APP_NAME} ${app.getVersion()} (${process.platform}, Electron ${process.versions.electron})`);
  buildMenu();
  await createWindow();

  pgHandle = await startPostgres({ binDir: paths.pgsql, dataDir, logDir, encrypt, decrypt }, status);
  await prepareDatabase(pgHandle, DB_NAME, paths.migrations, status);
  const dbUrl = pgHandle.url(DB_NAME);

  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl, max: 5 }) });
  status("Preparing roles and policies…");
  await seedBase(prisma);

  status("Starting the SentinelOS console…");
  const port = await freePort(47310);
  serverUrl = `http://127.0.0.1:${port}`;
  try {
    gateway = await startGateway({ dataDir, consolePort: port, encrypt, decrypt, log });
  } catch (e) {
    log(`Agent gateway unavailable: ${String(e)}`);
    dialog.showMessageBox({ type: "warning", title: "Computers can't connect", message: "SentinelOS started, but other computers can't connect to it.", detail: String(e instanceof Error ? e.message : e) });
  }
  if (gateway) {
    try {
      relay = await startRemoteRelay({ gateway: gateway.server, secret: remoteSecret, consoleOrigins: () => [`http://127.0.0.1:${port}`, `http://localhost:${port}`], log });
    } catch (e) {
      log(`Remote control unavailable: ${String(e)}`);
    }
    // Reach PCs on any network through the SentinelOS Relay set in Settings, if one is set.
    const db = prisma;
    let saved = "";
    relayLink = startRelayLink({
      gateway: gateway.server,
      spki: gateway.spki,
      sign: gateway.sign,
      getUrl: async () => {
        const row = await db.appSetting.findUnique({ where: { key: "relay" } });
        const v = row?.value as { url?: string } | null;
        return v?.url ? normaliseRelayUrl(v.url) : null;
      },
      onState: (st: RelayState) => {
        const key = `${st.state}|${st.url}|${st.error ?? ""}`;
        if (key === saved) return;
        saved = key;
        const value = { state: st.state, url: st.url, id: st.id, error: st.error ?? null, since: st.since };
        void db.appSetting.upsert({ where: { key: "relayStatus" }, create: { key: "relayStatus", value }, update: { value } }).catch(() => {});
      },
      log,
    });
  }
  try {
    portal = await startPortal({ dataDir, consolePort: port, encrypt, decrypt, log });
  } catch (e) {
    log(`Staff portal unavailable: ${String(e)}`);
  }
  const serverLog = fs.createWriteStream(path.join(logDir, "server.log"), { flags: "a" });
  server = spawn(process.execPath, [path.join(paths.server, "sentinel-start.cjs")], {
    cwd: paths.server,
    windowsHide: true,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      SENTINEL_PARENT_PID: String(process.pid),
      NODE_ENV: "production",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      DATABASE_URL: dbUrl,
      SENTINEL_DESKTOP: "1",
      SENTINEL_AGENT_URLS: gateway ? gateway.urls.join(",") : "",
      SENTINEL_AGENT_FINGERPRINT: gateway?.fingerprint ?? "",
      SENTINEL_AGENT_PUBKEY: gateway?.pubkey ?? "",
      SENTINEL_PORTAL_URL: portal?.url ?? "",
      SENTINEL_PORTAL_CERT: portal ? Buffer.from(portal.certPem).toString("base64") : "",
      SENTINEL_DATA_KEY: dataKey(),
      SENTINEL_REMOTE_SECRET: relay ? remoteSecret : "",
      SENTINEL_REMOTE_VIEWER_PORT: relay ? String(relay.viewerPort) : "",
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
  createTray();
  await win?.loadURL(serverUrl);
  // Automatic backups: one a day, the last 7 kept.
  setTimeout(() => void autoBackup(), 2 * 60_000).unref();
  setInterval(() => void autoBackup(), 6 * 3_600_000).unref();
}

/* ---------- automatic backups ---------- */

const autoBackupDir = () => path.join(app.getPath("userData"), "backups");
const KEEP_AUTO_BACKUPS = 7;

async function autoBackup() {
  if (!pgHandle || shuttingDown) return;
  const dir = autoBackupDir();
  fs.mkdirSync(dir, { recursive: true });
  const list = fs.readdirSync(dir).filter((f) => /^SentinelOS-auto-\d{4}-\d{2}-\d{2}\.sentinelbak$/.test(f)).sort();
  const today = new Date().toISOString().slice(0, 10);
  if (list.includes(`SentinelOS-auto-${today}.sentinelbak`)) return;
  const file = path.join(dir, `SentinelOS-auto-${today}.sentinelbak`);
  try {
    const { rows } = await backup(pgHandle.url(DB_NAME), file + ".part", app.getVersion());
    fs.renameSync(file + ".part", file);
    log(`Automatic backup saved (${rows} rows)`);
    for (const old of [...list, path.basename(file)].sort().slice(0, -KEEP_AUTO_BACKUPS)) fs.rmSync(path.join(dir, old), { force: true });
  } catch (e) {
    fs.rmSync(file + ".part", { force: true });
    log(`Automatic backup failed: ${e instanceof Error ? e.message : String(e)}`);
    if (Notification.isSupported()) new Notification({ title: "SentinelOS backup failed", body: "Tonight's automatic backup didn't complete. Use File > Back Up Database to make one now." }).show();
  }
}

/* ---------- forgotten administrator password ---------- */

/**
 * Anyone at this computer already has full access to its data (it's stored in their Windows
 * profile), so the desktop app can reset an administrator's password without the old one.
 */
async function resetAdminPassword() {
  if (!prisma || !win) return;
  const admins = await prisma.user.findMany({ where: { role: { name: "ADMIN" } }, orderBy: { email: "asc" }, take: 8, select: { id: true, email: true, name: true, totpEnabledAt: true } });
  if (admins.length === 0) return void dialog.showMessageBox(win, { type: "info", message: "There are no administrator accounts yet.", detail: "Open SentinelOS to create the first one." });
  const pick = await dialog.showMessageBox(win, {
    type: "question",
    title: "Reset an administrator's password",
    message: "Which administrator forgot their password?",
    detail: "They get a new temporary password and are signed out everywhere. This is recorded in the audit log.",
    buttons: [...admins.map((a) => a.email), "Cancel"],
    cancelId: admins.length,
    checkboxLabel: "Also turn off two-step sign-in (if they lost their phone and recovery codes)",
  });
  if (pick.response >= admins.length) return;
  const a = admins[pick.response];
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const pw = Array.from({ length: 14 }, () => chars[randomInt(chars.length)]).join("") + "-" + randomInt(10) + "x";
  await prisma.user.update({
    where: { id: a.id },
    data: {
      passwordHash: await bcrypt.hash(pw, 12),
      failedLoginCount: 0,
      lockedUntil: null,
      isActive: true,
      ...(pick.checkboxChecked ? { totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodeHashes: [] } : {}),
    },
  });
  await prisma.session.deleteMany({ where: { userId: a.id } });
  await prisma.auditLog.create({ data: { action: "user.password.reset_local", actorEmail: "desktop", targetType: "User", targetId: a.id, success: true, details: { email: a.email, twoStepReset: !!pick.checkboxChecked } } });
  clipboard.writeText(pw);
  await dialog.showMessageBox(win, {
    type: "info",
    title: "Password reset",
    message: `New temporary password for ${a.email}:`,
    detail: `${pw}\n\nIt's been copied to the clipboard. Sign in with it, then change it in Settings > Your account.`,
  });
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

/* ---------- tray ---------- */

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createTray() {
  if (tray) return;
  // tray.png is drawn for 16 pixels; Electron uses tray@2x.png on high-DPI screens.
  const img = nativeImage.createFromPath(paths.tray);
  tray = new Tray(img);
  tray.setToolTip("SentinelOS: monitoring your computers");
  tray.on("click", showWindow);
  tray.on("double-click", showWindow);
  refreshTrayMenu();
}

function refreshTrayMenu() {
  if (!tray) return;
  // Same name and arguments for reading and writing, so Windows finds the entry (and the uninstaller can remove it).
  const LOGIN = { name: APP_NAME, args: ["--hidden"] };
  const login = app.getLoginItemSettings(LOGIN);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open SentinelOS", click: showWindow },
      { type: "separator" },
      {
        label: "Start when I sign in",
        type: "checkbox",
        checked: login.openAtLogin,
        click: (item) => {
          app.setLoginItemSettings({ ...LOGIN, openAtLogin: item.checked });
          refreshTrayMenu();
        },
      },
      { type: "separator" },
      { label: "Quit SentinelOS", click: () => app.quit() },
    ])
  );
}

/* ---------- backup & restore ---------- */

async function backupDatabase() {
  if (!pgHandle || !win) return;
  const stamp = new Date().toISOString().slice(0, 10);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: "Back up SentinelOS database",
    defaultPath: path.join(app.getPath("documents"), `SentinelOS-backup-${stamp}.sentinelbak`),
    filters: [{ name: "SentinelOS backup", extensions: ["sentinelbak"] }],
  });
  if (canceled || !filePath) return;
  try {
    const { rows } = await backup(pgHandle.url(DB_NAME), filePath, app.getVersion());
    await prisma?.auditLog.create({ data: { action: "backup.create", actorEmail: "desktop", success: true, details: { file: path.basename(filePath), rows } } });
    dialog.showMessageBox(win, {
      type: "info",
      title: "Backup saved",
      message: "Your SentinelOS database was backed up.",
      detail: `${filePath}\n\nKeep this file somewhere safe. It contains your devices, tickets, users and audit log, plus the last 7 days of performance history.`,
    });
  } catch (e) {
    dialog.showErrorBox("Backup failed", String(e instanceof Error ? e.message : e));
  }
}

async function restoreDatabase() {
  if (!pgHandle || !win) return;
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: "Restore SentinelOS from a backup", properties: ["openFile"], filters: [{ name: "SentinelOS backup", extensions: ["sentinelbak"] }] });
  if (canceled || !filePaths[0]) return;
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    buttons: ["Replace my data", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    title: "Restore from backup",
    message: "Replace everything in SentinelOS with this backup?",
    detail: "All current devices, tickets, users and audit history are replaced by the backup's contents, and everyone is signed out. This cannot be undone. Back up first if you are unsure.",
  });
  if (response !== 0) return;
  try {
    const { rows } = await restore(pgHandle.url(DB_NAME), filePaths[0]);
    await prisma?.auditLog.create({ data: { action: "backup.restore", actorEmail: "desktop", success: true, details: { file: path.basename(filePaths[0]), rows } } });
    await dialog.showMessageBox(win, { type: "info", title: "Restored", message: "SentinelOS was restored from the backup. Sign in again to continue." });
    win.webContents.reload();
  } catch (e) {
    dialog.showErrorBox("Restore failed", `${String(e instanceof Error ? e.message : e)}\n\nYour existing data was not changed.`);
  }
}

/* ---------- menu ---------- */

function buildMenu() {
  const ready = !!serverUrl;
  const template: MenuItemConstructorOptions[] = [
    {
      label: "File",
      submenu: [
        { label: "Back Up Database…", enabled: ready, click: backupDatabase },
        { label: "Restore from Backup…", enabled: ready, click: restoreDatabase },
        { type: "separator" },
        { label: "Open in Web Browser", enabled: ready, click: () => shell.openExternal(serverUrl) },
        { label: "Open Data Folder", click: () => shell.openPath(app.getPath("userData")) },
        { label: "Open Logs Folder", click: () => shell.openPath(logDir) },
        { label: "Open Automatic Backups", click: () => { fs.mkdirSync(autoBackupDir(), { recursive: true }); void shell.openPath(autoBackupDir()); } },
        { type: "separator" },
        { label: "Exit", accelerator: "Alt+F4", click: () => app.quit() },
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
      label: "Help",
      submenu: [
        {
          label: "About SentinelOS",
          click: () =>
            dialog.showMessageBox({
              type: "info",
              title: "About SentinelOS",
              message: `SentinelOS ${app.getVersion()}`,
              detail: `IT monitoring and support for Windows, Mac and Linux computers.\n\nCopyright © 2026 Latif Naderi\nReleased under the MIT License.${gateway ? `\n\nAgents connect on port 47320.\nCertificate fingerprint:\n${gateway.fingerprint}` : ""}\n\nElectron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node.js ${process.versions.node}\nData folder: ${app.getPath("userData")}`,
              icon: fs.existsSync(paths.icon) ? paths.icon : undefined,
            }),
        },
        { label: "Reset an Administrator's Password…", enabled: ready, click: () => void resetAdminPassword() },
        { type: "separator" },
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
  try {
    server?.kill();
  } catch {
    /* already gone */
  }
  relay?.stop();
  relayLink?.stop();
  await gateway?.stop().catch(() => {});
  await portal?.stop().catch(() => {});
  await prisma?.$disconnect().catch(() => {});
  await pgHandle?.stop();
  log("Stopped cleanly.");
}

app.on("before-quit", (e) => {
  quitting = true;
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

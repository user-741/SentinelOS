/**
 * Runs a private PostgreSQL instance for the desktop app.
 *
 * - Binaries ship inside the app (resources/pgsql). Nothing is installed system-wide.
 * - The cluster lives in the user's app-data folder and listens on 127.0.0.1 only.
 * - A random password is generated on first run and kept encrypted with the OS keychain
 *   (Windows DPAPI via Electron safeStorage) when available.
 * - pg_ctl is used to start and stop the server because on Windows it drops administrator
 *   privileges automatically, which PostgreSQL requires.
 */
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import pg from "pg";

const run = promisify(execFile);
const isWin = process.platform === "win32";

export type PgOptions = {
  binDir: string;
  dataDir: string; // app data root; cluster is created in <dataDir>/pgdata
  logDir: string;
  encrypt: (plain: string) => Buffer;
  decrypt: (data: Buffer) => string;
};

export type PgHandle = {
  port: number;
  user: string;
  password: string;
  url: (db: string) => string;
  stop: () => Promise<void>;
};

const USER = "sentinel";
const PREFERRED_PORT = 54329;

function exe(binDir: string, name: string) {
  return path.join(binDir, isWin ? `${name}.exe` : name);
}

async function portIsFree(port: number) {
  return new Promise<boolean>((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.listen(port, "127.0.0.1", () => srv.close(() => resolve(true)));
  });
}

export async function freePort(preferred: number) {
  if (await portIsFree(preferred)) return preferred;
  return new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const p = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(p));
    });
  });
}

function loadOrCreatePassword(o: PgOptions): { password: string; fresh: boolean } {
  const file = path.join(o.dataDir, "db-credential.bin");
  if (fs.existsSync(file)) return { password: o.decrypt(fs.readFileSync(file)), fresh: false };
  const password = randomBytes(24).toString("base64url");
  fs.writeFileSync(file, o.encrypt(password), { mode: 0o600 });
  return { password, fresh: true };
}

async function waitForConnection(url: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    const c = new pg.Client({ connectionString: url });
    try {
      await c.connect();
      await c.query("SELECT 1");
      await c.end();
      return;
    } catch (e) {
      last = e;
      await c.end().catch(() => {});
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw new Error(`PostgreSQL did not accept connections in time: ${String(last)}`);
}

/**
 * Runs `pg_ctl start` and resolves when pg_ctl itself exits.
 * The server it launches keeps running in the background and, on Windows, inherits
 * pg_ctl's output handles, so waiting for those to close (as execFile does) would hang
 * forever. Output already goes to the log file (-l), so stdio is not captured.
 */
function pgCtlStart(bin: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, stdio: "ignore" });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("pg_ctl start timed out"));
    }, 90_000);
    child.once("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`pg_ctl start failed with exit code ${code}. See postgres.log in the logs folder.`));
    });
  });
}

export async function startPostgres(o: PgOptions, log: (m: string) => void): Promise<PgHandle> {
  fs.mkdirSync(o.dataDir, { recursive: true });
  fs.mkdirSync(o.logDir, { recursive: true });
  const pgdata = path.join(o.dataDir, "pgdata");
  const { password } = loadOrCreatePassword(o);
  const opts = { windowsHide: true, maxBuffer: 10 * 1024 * 1024 };

  if (!fs.existsSync(path.join(pgdata, "PG_VERSION"))) {
    log("Creating the local database (first run only)…");
    const pwfile = path.join(o.dataDir, `.pw-${randomBytes(6).toString("hex")}`);
    fs.writeFileSync(pwfile, password, { mode: 0o600 });
    try {
      await run(exe(o.binDir, "initdb"), ["-D", pgdata, "-U", USER, "-A", "scram-sha-256", `--pwfile=${pwfile}`, "-E", "UTF8", "--no-locale"], opts);
    } finally {
      fs.rmSync(pwfile, { force: true });
    }
  }

  // A previous session that crashed may have left the server running: stop it cleanly first.
  try {
    await run(exe(o.binDir, "pg_ctl"), ["status", "-D", pgdata], opts);
    log("Stopping a database left running by a previous session…");
    await run(exe(o.binDir, "pg_ctl"), ["stop", "-D", pgdata, "-m", "fast", "-w"], opts).catch(() => {});
  } catch {
    /* not running: expected */
  }

  const port = await freePort(PREFERRED_PORT);
  const serverOpts = [`-p ${port}`, "-c listen_addresses=127.0.0.1", "-c max_connections=100", "-c shared_buffers=128MB"];
  if (!isWin) serverOpts.push("-c unix_socket_directories=''");
  log("Starting the local database…");
  await pgCtlStart(exe(o.binDir, "pg_ctl"), ["start", "-D", pgdata, "-l", path.join(o.logDir, "postgres.log"), "-w", "-t", "60", "-o", serverOpts.join(" ")]);

  const url = (db: string) => `postgresql://${USER}:${encodeURIComponent(password)}@127.0.0.1:${port}/${db}`;
  await waitForConnection(url("postgres"), 30_000);

  return {
    port,
    user: USER,
    password,
    url,
    stop: async () => {
      await run(exe(o.binDir, "pg_ctl"), ["stop", "-D", pgdata, "-m", "fast", "-w", "-t", "20"], opts).catch(() => {});
    },
  };
}

/** Creates the application database if needed and applies any pending SQL migrations in order. */
export async function prepareDatabase(h: PgHandle, dbName: string, migrationsDir: string, log: (m: string) => void) {
  const admin = new pg.Client({ connectionString: h.url("postgres") });
  await admin.connect();
  try {
    const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (exists.rowCount === 0) {
      log("Creating the SentinelOS database…");
      await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, "")}"`);
    }
  } finally {
    await admin.end();
  }

  const c = new pg.Client({ connectionString: h.url(dbName) });
  await c.connect();
  try {
    await c.query(`CREATE TABLE IF NOT EXISTS "_sentinel_migrations" (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const applied = new Set((await c.query<{ name: string }>(`SELECT name FROM "_sentinel_migrations"`)).rows.map((r) => r.name));
    const dirs = fs
      .readdirSync(migrationsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    for (const name of dirs) {
      if (applied.has(name)) continue;
      log(`Applying database update ${name}…`);
      const sql = fs.readFileSync(path.join(migrationsDir, name, "migration.sql"), "utf8");
      await c.query("BEGIN");
      try {
        await c.query(sql);
        await c.query(`INSERT INTO "_sentinel_migrations"(name) VALUES ($1)`, [name]);
        await c.query("COMMIT");
      } catch (e) {
        await c.query("ROLLBACK");
        throw e;
      }
    }
  } finally {
    await c.end();
  }
}

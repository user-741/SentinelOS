/**
 * Database backup and restore for the desktop app, without external tools.
 *
 * Format: gzip-compressed JSON lines. Line 1 is a header (format, app version, applied
 * migrations); each following line is { table, rows }. Restore refuses a backup made with a
 * different database version and runs entirely in one transaction, so a failed restore
 * leaves existing data untouched.
 * To keep backups a sensible size, performance history is limited to the last 7 days.
 */
import fs from "node:fs";
import zlib from "node:zlib";
import readline from "node:readline";
import pg from "pg";

const FORMAT = "sentinelos-backup";
const RECENT_ONLY: Record<string, string> = {
  DeviceMetric: `"collectedAt" > now() - interval '7 days'`,
  DeviceHeartbeat: `"receivedAt" > now() - interval '7 days'`,
};
const SKIP = new Set(["Session"]); // restored users sign in again

async function tables(c: pg.Client) {
  const r = await c.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_sentinel_migrations' ORDER BY table_name`
  );
  return r.rows.map((x) => x.table_name).filter((t) => !SKIP.has(t));
}

async function migrations(c: pg.Client) {
  return (await c.query<{ name: string }>(`SELECT name FROM "_sentinel_migrations" ORDER BY name`)).rows.map((r) => r.name);
}

const q = (t: string) => `"${t.replace(/"/g, '""')}"`;

export async function backup(url: string, file: string, appVersion: string) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const tmp = `${file}.partial`;
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const gz = zlib.createGzip();
    const out = fs.createWriteStream(tmp);
    gz.pipe(out);
    const write = (o: unknown) => new Promise<void>((res) => (gz.write(JSON.stringify(o) + "\n") ? res() : gz.once("drain", () => res())));
    await write({ format: FORMAT, version: 1, appVersion, createdAt: new Date().toISOString(), migrations: await migrations(c) });
    let total = 0;
    for (const t of await tables(c)) {
      const where = RECENT_ONLY[t] ? ` WHERE ${RECENT_ONLY[t]}` : "";
      const r = await c.query(`SELECT coalesce(json_agg(x), '[]'::json) AS rows FROM (SELECT * FROM ${q(t)}${where}) x`);
      const rows = r.rows[0].rows as unknown[];
      total += rows.length;
      await write({ table: t, rows });
    }
    await c.query("COMMIT");
    await new Promise<void>((res, rej) => {
      out.on("finish", res);
      out.on("error", rej);
      gz.end();
    });
    fs.renameSync(tmp, file);
    return { rows: total };
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    fs.rmSync(tmp, { force: true });
    throw e;
  } finally {
    await c.end();
  }
}

export async function restore(url: string, file: string) {
  const lines = readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    let header: { format?: string; migrations?: string[] } | null = null;
    const current = await migrations(c);
    const all = await tables(c);
    let restored = 0;
    for await (const line of lines) {
      if (!line.trim()) continue;
      const obj = JSON.parse(line);
      if (!header) {
        header = obj;
        if (header!.format !== FORMAT) throw new Error("This file is not a SentinelOS backup.");
        if (JSON.stringify(header!.migrations) !== JSON.stringify(current))
          throw new Error("This backup was made with a different version of SentinelOS. Install the matching version to restore it.");
        await c.query("BEGIN");
        await c.query(`TRUNCATE ${[...all, "Session"].map(q).join(", ")} RESTART IDENTITY CASCADE`);
        await c.query("SET CONSTRAINTS ALL DEFERRED");
        continue;
      }
      if (!all.includes(obj.table)) continue;
      if (obj.rows.length) {
        await c.query(`INSERT INTO ${q(obj.table)} SELECT * FROM json_populate_recordset(NULL::${q(obj.table)}, $1::json)`, [JSON.stringify(obj.rows)]);
        restored += obj.rows.length;
      }
    }
    if (!header) throw new Error("The backup file is empty.");
    // Move auto-increment counters past the restored rows.
    const seqs = await c.query<{ tbl: string; col: string }>(
      `SELECT table_name AS tbl, column_name AS col FROM information_schema.columns WHERE table_schema = 'public' AND column_default LIKE 'nextval(%'`
    );
    for (const s of seqs.rows)
      await c.query(`SELECT setval(pg_get_serial_sequence($1, $2), GREATEST(coalesce((SELECT max(${q(s.col)}) FROM ${q(s.tbl)}), 0), 1))`, [`"${s.tbl}"`, s.col]);
    await c.query("COMMIT");
    return { rows: restored };
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
}

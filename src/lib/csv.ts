/** CSV encoding with protection against spreadsheet formula injection. Pure. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = v instanceof Date ? v.toISOString() : typeof v === "bigint" ? v.toString() : String(v);
  // A value starting with = + - @ (or tab/CR) would be run as a formula by Excel.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return "﻿" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function csvResponse(name: string, body: string) {
  const date = new Date().toISOString().slice(0, 10);
  return new Response(body, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="sentinelos-${name}-${date}.csv"`, "cache-control": "no-store" },
  });
}

/** Streams a CSV in batches, so exports of any size work without holding every row in memory. */
export function csvStreamResponse(name: string, header: string[], batches: AsyncIterable<unknown[][]>) {
  const date = new Date().toISOString().slice(0, 10);
  const enc = new TextEncoder();
  const it = batches[Symbol.asyncIterator]();
  let started = false;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!started) {
        started = true;
        controller.enqueue(enc.encode("﻿" + header.map(csvCell).join(",") + "\r\n"));
        return;
      }
      const { value, done } = await it.next();
      if (done) return controller.close();
      if (value.length) controller.enqueue(enc.encode(value.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n"));
    },
    async cancel() {
      await it.return?.();
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="sentinelos-${name}-${date}.csv"`, "cache-control": "no-store" },
  });
}

/** Reads a table in pages by id. `fetch` gets the last id seen (undefined for the first page). */
export async function* pagesById<K, T extends { id: K }>(fetch: (afterId?: K) => Promise<T[]>, map: (row: T) => unknown[]) {
  let after: K | undefined;
  for (;;) {
    const rows = await fetch(after);
    if (rows.length === 0) return;
    yield rows.map(map);
    after = rows[rows.length - 1].id;
  }
}

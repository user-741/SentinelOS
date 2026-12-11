import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, parseJson } from "@/lib/api";
import { requirePermission } from "@/lib/auth/session";
import { cellLabel, reportConfigSchema } from "@/lib/report-config";
import { runReport } from "@/lib/reports";

const PREVIEW = 500;

/** Runs a report and returns the first rows for the preview, plus counts per group. */
export const POST = handler(async (req: Request) => {
  await requirePermission("reports:export");
  const { config } = await parseJson(req, z.object({ config: reportConfigSchema }).strict());
  const r = await runReport(config);
  const columns = config.columns.map((k) => ({ key: k, label: r.def.fields.find((f) => f.key === k)!.label }));
  return NextResponse.json({
    columns,
    rows: r.rows.slice(0, PREVIEW).map((row) => config.columns.map((k) => cellLabel(row[k], r.def.fields.find((f) => f.key === k)?.type))),
    total: r.rows.length,
    groups: r.groups?.map((g) => ({ ...g, value: g.value === "(none)" ? g.value : cellLabel(g.value, r.def.fields.find((f) => f.key === config.groupBy)?.type) })) ?? null,
    truncated: r.truncated,
  });
});

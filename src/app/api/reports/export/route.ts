import { prisma } from "@/lib/db";
import { handler, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { csvResponse, toCsv } from "@/lib/csv";
import { cellLabel, reportConfigSchema, type ReportConfig } from "@/lib/report-config";
import { runReport } from "@/lib/reports";

/**
 * Downloads a report as CSV: a saved one (?id=) or one being built (?config= as JSON).
 * With grouping, the CSV is the counts per group.
 */
export const GET = handler(async (req: Request) => {
  const user = await requirePermission("reports:export");
  const q = new URL(req.url).searchParams;
  let config: ReportConfig;
  let name = "report";
  const id = q.get("id");
  if (id) {
    const saved = await prisma.savedReport.findFirst({ where: { id, OR: [{ createdById: user.id }, { shared: true }] } });
    if (!saved) throw new HttpError(404, "Report not found");
    config = reportConfigSchema.parse(saved.config);
    name = saved.name;
  } else {
    let raw: unknown;
    try {
      raw = JSON.parse(q.get("config") ?? "");
    } catch {
      throw new HttpError(422, "Invalid report");
    }
    config = reportConfigSchema.parse(raw);
  }
  const r = await runReport(config);
  await audit({ actor: user, action: "report.export", success: true, ipAddress: await clientIp(), details: { dataset: config.dataset, rows: r.rows.length, saved: id ?? null } });
  const file = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "report";
  if (r.groups) {
    const label = r.def.fields.find((f) => f.key === config.groupBy)!.label;
    return csvResponse(file, toCsv([label, "Count"], r.groups.map((g) => [g.value, g.count])));
  }
  const fields = config.columns.map((k) => r.def.fields.find((f) => f.key === k)!);
  return csvResponse(file, toCsv(fields.map((f) => f.label), r.rows.map((row) => config.columns.map((k) => cellLabel(row[k], r.def.fields.find((f) => f.key === k)?.type)))));
});
// Saved-report links are GETs so they can be opened or scheduled; nothing here changes data.
export const dynamic = "force-dynamic";

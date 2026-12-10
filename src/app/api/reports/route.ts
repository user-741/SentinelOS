import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { reportConfigSchema } from "@/lib/report-config";

const saveSchema = z.object({ name: z.string().trim().min(1).max(80), shared: z.boolean().default(false), config: reportConfigSchema }).strict();

/** Saves a report. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("reports:export");
  const input = await parseJson(req, saveSchema);
  if ((await prisma.savedReport.count({ where: { createdById: user.id } })) >= 100) throw new HttpError(422, "You have 100 saved reports. Delete some first.");
  const r = await prisma.savedReport.create({ data: { name: input.name, shared: input.shared, config: input.config, dataset: input.config.dataset, createdById: user.id } });
  await audit({ actor: user, action: "report.save", targetType: "SavedReport", targetId: r.id, success: true, ipAddress: await clientIp(), details: { name: r.name, dataset: r.dataset } });
  return NextResponse.json({ report: { id: r.id } }, { status: 201 });
});

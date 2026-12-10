import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { can } from "@/lib/auth/rbac";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { reportConfigSchema } from "@/lib/report-config";
import { idSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

async function own(id: string, userId: string, admin: boolean) {
  const r = await prisma.savedReport.findUnique({ where: { id } });
  if (!r || (r.createdById !== userId && !(admin && r.shared))) throw new HttpError(404, "Report not found");
  return r;
}

/** Updates your report (or a shared one, for administrators). */
export const PUT = handler(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const user = await requirePermission("reports:export");
  const id = idSchema.parse((await ctx.params).id);
  await own(id, user.id, can(user.role, "settings:manage"));
  const input = await parseJson(req, z.object({ name: z.string().trim().min(1).max(80), shared: z.boolean().default(false), config: reportConfigSchema }).strict());
  await prisma.savedReport.update({ where: { id }, data: { name: input.name, shared: input.shared, config: input.config, dataset: input.config.dataset } });
  await audit({ actor: user, action: "report.update", targetType: "SavedReport", targetId: id, success: true, ipAddress: await clientIp() });
  return NextResponse.json({ ok: true });
});

export const DELETE = handler(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const user = await requirePermission("reports:export");
  const id = idSchema.parse((await ctx.params).id);
  const r = await own(id, user.id, can(user.role, "settings:manage"));
  await prisma.savedReport.delete({ where: { id } });
  await audit({ actor: user, action: "report.delete", targetType: "SavedReport", targetId: id, success: true, ipAddress: await clientIp(), details: { name: r.name } });
  return NextResponse.json({ ok: true });
});

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { idSchema } from "@/lib/validation";
import { startRun, targetDeviceIds } from "@/lib/automation";

/** Runs a scheduled automation now, on all its PCs. */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const user = await requirePermission("automation:manage");
  const id = idSchema.parse((await ctx.params).id);
  const w = await prisma.automationWorkflow.findUnique({ where: { id } });
  if (!w) throw new HttpError(404, "Automation not found");
  if (w.trigger !== "SCHEDULE") throw new HttpError(422, "Alert automations run when their alert opens");
  const r = await startRun(w, "MANUAL", await targetDeviceIds(w));
  if ("error" in r && r.error) throw new HttpError(422, r.error);
  await audit({ actor: user, action: "automation.run", targetType: "AutomationWorkflow", targetId: id, success: true, ipAddress: await clientIp(), details: { name: w.name, devices: r.queued } });
  return NextResponse.json(r, { status: 201 });
});

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSameOrigin, handler, parseJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth/session";
import { workflowData, workflowSchema } from "@/lib/automation-input";

export const GET = handler(async () => {
  await requirePermission("automation:view");
  const workflows = await prisma.automationWorkflow.findMany({ orderBy: { createdAt: "asc" } });
  return NextResponse.json({ workflows });
});

/** Creates an automation. Administrators only: it runs commands without asking each time. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  const user = await requirePermission("automation:manage");
  const input = await parseJson(req, workflowSchema);
  const { template, data } = await workflowData(input);
  const w = await prisma.automationWorkflow.create({ data: { ...data, createdById: user.id } });
  await audit({ actor: user, action: "automation.create", targetType: "AutomationWorkflow", targetId: w.id, success: true, ipAddress: await clientIp(), details: { name: w.name, trigger: w.trigger, template: template.key, risk: template.risk, target: w.targetKind } });
  return NextResponse.json({ workflow: w }, { status: 201 });
});

import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/api";
import { validateParams, type ParamSpec } from "@/lib/command-params";
import { HOUR_INTERVALS, nextRun, scheduleOf } from "@/lib/schedule";
import { SERVICE_PLACEHOLDER } from "@/lib/automation-rules";

const ALERT_TYPES = ["HIGH_CPU", "HIGH_MEMORY", "LOW_DISK", "DEVICE_OFFLINE", "SERVICE_STOPPED", "DEFENDER_THREAT", "SECURITY_OFF", "AGENT_PROBLEM", "REMOTE_TOOL"] as const;

export const workflowSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(500).default(""),
    trigger: z.enum(["SCHEDULE", "ALERT"]),
    scheduleKind: z.enum(["HOURLY", "DAILY", "WEEKLY"]).optional(),
    timeOfDay: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a 24-hour time like 03:00").optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    intervalHours: z.number().int().optional(),
    alertType: z.enum(ALERT_TYPES).optional(),
    cooldownMinutes: z.number().int().min(5).max(10_080).default(60),
    targetKind: z.enum(["ALL", "GROUP", "TAG", "DEVICES"]).default("ALL"),
    targetGroupId: z.string().max(40).optional(),
    targetTag: z.string().trim().max(40).optional(),
    targetDeviceIds: z.array(z.string().max(40)).max(5000).default([]),
    templateKey: z.string().max(60),
    parameters: z.record(z.string(), z.union([z.string(), z.number()])).default({}),
    isEnabled: z.boolean().default(true),
    createTicket: z.boolean().default(false),
  })
  .strict();

export type WorkflowInput = z.infer<typeof workflowSchema>;

/** Checks a workflow and returns the database fields for it. */
export async function workflowData(input: WorkflowInput, now = new Date()) {
  const template = await prisma.commandTemplate.findUnique({ where: { key: input.templateKey } });
  if (!template || !template.isEnabled) throw new HttpError(422, "That command is not on the approved list");
  // The stopped-service placeholder is only meaningful for "restart a service" on a service alert.
  const usesPlaceholder = Object.values(input.parameters).includes(SERVICE_PLACEHOLDER);
  if (usesPlaceholder && !(input.trigger === "ALERT" && input.alertType === "SERVICE_STOPPED" && input.templateKey === "restart-service"))
    throw new HttpError(422, "\"The service that stopped\" can only be used to restart a service when a service stops");
  const sample = Object.fromEntries(Object.entries(input.parameters).map(([k, v]) => [k, v === SERVICE_PLACEHOLDER ? "Spooler" : v]));
  const checked = validateParams(template.parameters as ParamSpec[], sample);
  if (!checked.ok) throw new HttpError(422, checked.error);
  const parameters = Object.fromEntries(Object.entries(checked.values).map(([k, v]) => [k, input.parameters[k] === SERVICE_PLACEHOLDER ? SERVICE_PLACEHOLDER : v]));

  if (input.targetKind === "GROUP" && !(input.targetGroupId && (await prisma.deviceGroup.findUnique({ where: { id: input.targetGroupId } })))) throw new HttpError(422, "Choose a group");
  if (input.targetKind === "TAG" && !input.targetTag) throw new HttpError(422, "Enter a tag");
  if (input.targetKind === "DEVICES" && input.targetDeviceIds.length === 0) throw new HttpError(422, "Choose at least one PC");

  let schedule = { scheduleKind: null as string | null, timeOfDay: null as string | null, weekdays: [] as number[], intervalHours: null as number | null, nextRunAt: null as Date | null };
  if (input.trigger === "SCHEDULE") {
    if (input.scheduleKind === "HOURLY" && !HOUR_INTERVALS.includes(input.intervalHours ?? 0)) throw new HttpError(422, "Choose how many hours between runs");
    if ((input.scheduleKind === "DAILY" || input.scheduleKind === "WEEKLY") && !input.timeOfDay) throw new HttpError(422, "Choose a time");
    if (input.scheduleKind === "WEEKLY" && input.weekdays.length === 0) throw new HttpError(422, "Choose at least one day");
    schedule = { scheduleKind: input.scheduleKind ?? null, timeOfDay: input.timeOfDay ?? null, weekdays: input.weekdays, intervalHours: input.intervalHours ?? null, nextRunAt: null };
    const s = scheduleOf(schedule);
    if (!s) throw new HttpError(422, "Choose when it should run");
    schedule.nextRunAt = nextRun(s, now);
  } else if (!input.alertType) throw new HttpError(422, "Choose which alert starts it");

  return {
    template,
    data: {
      name: input.name,
      description: input.description,
      trigger: input.trigger,
      ...schedule,
      alertType: input.trigger === "ALERT" ? input.alertType! : null,
      alertCursor: input.trigger === "ALERT" ? now : null,
      cooldownMinutes: input.cooldownMinutes,
      targetKind: input.targetKind,
      targetGroupId: input.targetKind === "GROUP" ? input.targetGroupId! : null,
      targetTag: input.targetKind === "TAG" ? input.targetTag! : null,
      targetDeviceIds: input.targetKind === "DEVICES" ? input.targetDeviceIds : [],
      steps: [{ templateKey: input.templateKey, parameters }],
      isEnabled: input.isEnabled,
      createTicket: input.trigger === "ALERT" && input.createTicket,
    },
  };
}

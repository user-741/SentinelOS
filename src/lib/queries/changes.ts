import "server-only";
import { prisma } from "@/lib/db";
import { describeChange, LOOKBACK_HOURS, rankChanges, type ChangeCategory } from "@/lib/changes";

const HOUR = 3_600_000;

/**
 * For a list of alerts, returns the changes on each alert's device in the hours before it started,
 * likeliest causes first. One query for the whole list.
 */
export async function changesBeforeAlerts(alerts: { id: string; deviceId: string; type: string; title: string; detectedAt: Date }[]) {
  const result = new Map<string, ReturnType<typeof rankChanges<ChangeRow>>>();
  if (alerts.length === 0) return result;
  const from = new Date(Math.min(...alerts.map((a) => a.detectedAt.getTime())) - LOOKBACK_HOURS * HOUR);
  const to = new Date(Math.max(...alerts.map((a) => a.detectedAt.getTime())) + 60_000);
  const rows = await prisma.deviceChange.findMany({
    where: { deviceId: { in: [...new Set(alerts.map((a) => a.deviceId))] }, detectedAt: { gte: from, lte: to } },
    orderBy: { detectedAt: "desc" },
    take: 5000,
  });
  for (const a of alerts) {
    // Changes found in the same check-in that raised the alert count too (up to a minute after).
    const start = a.detectedAt.getTime() - LOOKBACK_HOURS * HOUR;
    const end = a.detectedAt.getTime() + 60_000;
    const mine = rows.filter((r) => r.deviceId === a.deviceId && r.detectedAt.getTime() >= start && r.detectedAt.getTime() <= end);
    result.set(a.id, rankChanges(a, mine));
  }
  return result;
}

export type ChangeRow = { id: string; deviceId: string; detectedAt: Date; category: ChangeCategory; kind: string; subject: string; before: string | null; after: string | null };

/** Plain-text list for a ticket description. */
export async function changesTextForAlert(alert: { id: string; deviceId: string; type: string; title: string; detectedAt: Date }) {
  const ranked = (await changesBeforeAlerts([alert])).get(alert.id) ?? [];
  if (ranked.length === 0) return `No changes were recorded on this device in the ${LOOKBACK_HOURS} hours before the alert.`;
  const lines = ranked.slice(0, 15).map((c) => `- ${describeChange(c)}${c.likely ? " (likely related)" : ""}, ${c.detectedAt.toLocaleString("en-AU")}`);
  const more = ranked.length > 15 ? `\n- and ${ranked.length - 15} more (see the device's Changes tab)` : "";
  return `Changes on this device in the ${LOOKBACK_HOURS} hours before the alert:\n${lines.join("\n")}${more}`;
}

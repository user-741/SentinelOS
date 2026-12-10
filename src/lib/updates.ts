/**
 * Windows Update results reported by the "Check for Windows updates" command.
 * The parser is pure so it can be tested with PowerShell-shaped output.
 */

export type ScannedUpdate = { updateId: string; kb: string | null; title: string; severity: string | null; category: string | null; sizeBytes: bigint | null; isSecurity: boolean };
export type UpdateScan = { scannedAt: Date; updates: ScannedUpdate[] };

const asArray = <T,>(v: T | T[] | null | undefined): T[] => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** Category shown for an update: the most specific one Windows gives. */
const CATEGORY_ORDER = ["Security Updates", "Critical Updates", "Definition Updates", "Update Rollups", "Feature Packs", "Service Packs", "Updates", "Tools"];

export function parseUpdateScan(stdout: string | null | undefined): UpdateScan | null {
  if (!stdout) return null;
  // PowerShell may prefix a byte-order mark or print other lines first; take the JSON object.
  const text = stdout.replace(/^﻿/, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  let raw: { scannedAt?: string; updates?: unknown };
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  const updates: ScannedUpdate[] = [];
  const seen = new Set<string>();
  for (const u of asArray(raw.updates as Record<string, unknown> | Record<string, unknown>[])) {
    if (!u || typeof u !== "object") continue;
    const id = String(u.id ?? "").trim();
    const title = String(u.title ?? "").trim();
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    const cats = asArray(u.categories as string | string[]).map(String);
    const severity = typeof u.severity === "string" && u.severity.trim() ? u.severity.trim() : null;
    const size = Number(u.sizeBytes);
    updates.push({
      updateId: id.slice(0, 100),
      kb: typeof u.kb === "string" && /^KB\d{4,8}$/.test(u.kb) ? u.kb : null,
      title: title.slice(0, 500),
      severity,
      category: CATEGORY_ORDER.find((c) => cats.includes(c)) ?? cats[0] ?? null,
      sizeBytes: Number.isFinite(size) && size > 0 ? BigInt(Math.round(size)) : null,
      isSecurity: cats.includes("Security Updates") || !!severity,
    });
  }
  const at = raw.scannedAt ? new Date(raw.scannedAt) : new Date();
  return { scannedAt: Number.isNaN(at.getTime()) ? new Date() : at, updates };
}

/** Replaces a device's list of missing updates with a new scan. */
export async function storeUpdateScan(deviceId: string, scan: UpdateScan) {
  const { prisma } = await import("@/lib/db");
  await prisma.$transaction(
    async (tx) => {
      await tx.deviceUpdate.deleteMany({ where: { deviceId } });
      await tx.deviceUpdate.createMany({ data: scan.updates.map((u) => ({ deviceId, ...u, detectedAt: scan.scannedAt })), skipDuplicates: true });
      await tx.device.update({ where: { id: deviceId }, data: { updatesScannedAt: scan.scannedAt } });
    },
    { maxWait: 20_000, timeout: 60_000 },
  );
}

/** Result of an "Install Windows updates" command. */
export type InstallResult = { installed: { kb: string | null; title: string }[]; failed: { kb: string | null; title: string; resultCode?: number; error?: string }[]; rebootRequired: boolean; restartScheduled: boolean; restorePoint?: string; message?: string };

export function parseInstallResult(stdout: string | null | undefined): InstallResult | null {
  if (!stdout) return null;
  const text = stdout.replace(/^﻿/, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const r = JSON.parse(text.slice(start, end + 1));
    const item = (x: Record<string, unknown>) => ({ kb: typeof x.kb === "string" ? x.kb : null, title: String(x.title ?? ""), resultCode: typeof x.resultCode === "number" ? x.resultCode : undefined, error: typeof x.error === "string" ? x.error : undefined });
    return {
      installed: asArray(r.installed).map(item),
      failed: asArray(r.failed).map(item),
      rebootRequired: !!r.rebootRequired,
      restartScheduled: !!r.restartScheduled,
      message: typeof r.message === "string" ? r.message : undefined,
      restorePoint: typeof r.restorePoint === "string" ? r.restorePoint : undefined,
    };
  } catch {
    return null;
  }
}

/** Plain English for Windows Update result codes. */
export const RESULT_TEXT: Record<number, string> = { 0: "Not started", 1: "In progress", 2: "Installed", 3: "Installed with errors", 4: "Failed", 5: "Cancelled", [-1]: "Download failed" };

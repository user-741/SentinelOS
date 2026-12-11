/**
 * Turns an agent's posture report into pass/fail checks an IT team can act on.
 * Pure so it can be unit-tested and reused on the dashboard and device page.
 */
export type PostureReport = {
  defender?: { antivirusEnabled?: boolean | null; realTimeProtection?: boolean | null; signatureAgeDays?: number | null; quickScanAgeDays?: number | null };
  firewall?: { domain?: boolean | null; private?: boolean | null; public?: boolean | null };
  bitlocker?: { protection?: "On" | "Off" | "Unknown" };
  updates?: { lastInstalledAt?: string | Date | null; lastInstalledKb?: string | null; rebootRequired?: boolean | null };
  remoteDesktop?: { enabled?: boolean | null; nla?: boolean | null; port?: number | null };
  threats?: { id?: string; name?: string; detectedAt?: string | Date | null; status?: number | null; resources?: string[] }[];
  localAdmins?: { name?: string; kind?: string; source?: string }[];
  directory?: { joined?: boolean | null; domain?: string; adTools?: boolean | null };
};

export type CheckResult = { key: string; label: string; ok: boolean | null; detail: string; fix: string };

const daysSince = (d?: string | Date | null) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000) : null);

export function postureChecks(p: PostureReport | null | undefined): CheckResult[] {
  const d = p?.defender ?? {};
  const f = p?.firewall ?? {};
  const fwValues = [f.domain, f.private, f.public];
  const fwKnown = fwValues.some((v) => v !== null && v !== undefined);
  const updAge = daysSince(p?.updates?.lastInstalledAt);
  const sigAge = d.signatureAgeDays ?? null;
  return [
    {
      key: "antivirus",
      label: "Antivirus on",
      ok: d.antivirusEnabled === undefined || d.antivirusEnabled === null ? null : d.antivirusEnabled && d.realTimeProtection !== false,
      detail: d.antivirusEnabled == null ? "Not reported" : d.antivirusEnabled ? (d.realTimeProtection === false ? "Real-time protection is off" : "Microsoft Defender is protecting this device") : "Antivirus is turned off",
      fix: "Open Windows Security > Virus & threat protection and turn on real-time protection.",
    },
    {
      key: "signatures",
      label: "Antivirus definitions current",
      ok: sigAge === null ? null : sigAge <= 3,
      detail: sigAge === null ? "Not reported" : sigAge === 0 ? "Updated today" : `${sigAge} day${sigAge === 1 ? "" : "s"} old`,
      fix: "Run Windows Update, or Windows Security > Virus & threat protection > Protection updates.",
    },
    {
      key: "firewall",
      label: "Firewall on",
      ok: fwKnown ? fwValues.every((v) => v !== false) : null,
      detail: !fwKnown ? "Not reported" : fwValues.every((v) => v !== false) ? "On for all network profiles" : `Off for: ${["Domain", "Private", "Public"].filter((_, i) => fwValues[i] === false).join(", ")}`,
      fix: "Open Windows Security > Firewall & network protection and turn the firewall on for each network type.",
    },
    {
      key: "bitlocker",
      label: "Disk encrypted (BitLocker)",
      ok: !p?.bitlocker?.protection || p.bitlocker.protection === "Unknown" ? null : p.bitlocker.protection === "On",
      detail: !p?.bitlocker?.protection || p.bitlocker.protection === "Unknown" ? "Not available on this edition or not reported" : p.bitlocker.protection === "On" ? "System drive is encrypted" : "System drive is not encrypted",
      fix: "Turn on BitLocker (Windows Pro/Enterprise) or Device Encryption in Settings > Privacy & security.",
    },
    {
      key: "updates",
      label: "Windows updates recent",
      ok: updAge === null ? null : updAge <= 35 && p?.updates?.rebootRequired !== true,
      detail:
        updAge === null
          ? "Not reported"
          : `Last update ${updAge === 0 ? "today" : updAge === 1 ? "yesterday" : `${updAge} days ago`}${p?.updates?.lastInstalledKb ? ` (${p.updates.lastInstalledKb})` : ""}${p?.updates?.rebootRequired ? ", restart needed" : ""}`,
      fix: "Open Settings > Windows Update, install updates, and restart if asked.",
    },
  ];
}

/** Compliant = every reported check passes. Devices that have not reported posture are "unknown". */
export function postureSummary(p: PostureReport | null | undefined): "compliant" | "at_risk" | "unknown" {
  if (!p) return "unknown";
  const checks = postureChecks(p).filter((c) => c.ok !== null);
  if (checks.length === 0) return "unknown";
  return checks.every((c) => c.ok) ? "compliant" : "at_risk";
}

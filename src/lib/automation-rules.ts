/** Rules for automation workflows. Pure, so they can be unit-tested. */
export type Step = { templateKey: string; parameters?: Record<string, string | number> };

/** In an alert workflow, this parameter value means "the service that stopped". */
export const SERVICE_PLACEHOLDER = "{stopped service}";

/** Fills in placeholders from the alert that triggered the run. */
export function resolveParameters(params: Record<string, string | number>, alert?: { dedupeKey: string }): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === SERVICE_PLACEHOLDER) {
      const m = alert ? /:SERVICE_STOPPED:(.+)$/.exec(alert.dedupeKey) : null;
      if (!m) throw new Error("This workflow restarts the stopped service, but the alert doesn't name a service");
      out[k] = m[1];
    } else out[k] = v;
  }
  return out;
}

export const ALERT_LABEL: Record<string, string> = {
  HIGH_CPU: "High CPU",
  HIGH_MEMORY: "High memory",
  LOW_DISK: "Low disk space",
  DEVICE_OFFLINE: "PC stopped checking in",
  SERVICE_STOPPED: "Critical service stopped",
};

/** Ready-made workflows offered on the Automation page. */
type RecipeDef = {
  id: string;
  name: string;
  description: string;
  trigger: "SCHEDULE" | "ALERT";
  alertType?: string;
  schedule?: { kind: "HOURLY" | "DAILY" | "WEEKLY"; timeOfDay?: string; weekdays?: number[]; intervalHours?: number };
  step: { templateKey: string; parameters: Record<string, string | number> };
};

export const RECIPES: RecipeDef[] = [
  {
    id: "restart-stopped-services",
    name: "Restart critical services that stop",
    description: "When a critical Windows service (such as Microsoft Defender, the firewall or DNS Client) stops, restart it.",
    trigger: "ALERT",
    alertType: "SERVICE_STOPPED",
    step: { templateKey: "restart-service", parameters: { ServiceName: SERVICE_PLACEHOLDER } },
  },
  {
    id: "clean-low-disk",
    name: "Free up space when a disk is nearly full",
    description: "When a PC's system drive is low on space, delete old temporary files and empty the Recycle Bin.",
    trigger: "ALERT",
    alertType: "LOW_DISK",
    step: { templateKey: "clean-disk", parameters: {} },
  },
  {
    id: "weekly-security-updates",
    name: "Install security updates every Sunday at 3:00",
    description: "Installs missing security updates and restarts PCs that need it, with a 10-minute warning.",
    trigger: "SCHEDULE",
    schedule: { kind: "WEEKLY", timeOfDay: "03:00", weekdays: [0] },
    step: { templateKey: "install-windows-updates", parameters: { Scope: "Security", Restart: "IfNeeded" } },
  },
  {
    id: "daily-update-check",
    name: "Check for updates every day at 12:00",
    description: "Keeps the Updates page current without installing anything.",
    trigger: "SCHEDULE",
    schedule: { kind: "DAILY", timeOfDay: "12:00" },
    step: { templateKey: "scan-windows-updates", parameters: {} },
  },
];

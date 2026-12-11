/**
 * Plain-language text for audit log entries, so people read "Ran Get computer information:
 * succeeded" instead of raw JSON. The raw details stay in the CSV export. Pure.
 */

const ACTION: Record<string, string> = {
  "auth.login": "Signed in",
  "auth.logout": "Signed out",
  "setup.first_admin": "Created the first administrator",
  "account.password.change": "Changed their password",
  "account.twostep.enable": "Turned on two-step sign-in",
  "account.twostep.disable": "Turned off two-step sign-in",
  "account.twostep.recovery_codes": "Made new recovery codes",
  "user.create": "Added a user",
  "user.twostep.reset": "Reset a user's two-step sign-in",
  "device.enroll": "Computer added",
  "device.update": "Changed computer details",
  "device.decommission": "Removed a computer",
  "command.queue": "Sent a command",
  "command.result": "Command finished",
  "command.cancel": "Cancelled a command",
  "remote.connect": "Opened Remote Desktop",
  "agent.tamper": "Someone tried to stop or remove the agent",
  "agent.removed-on-pc": "Agent removed on the PC with its removal code",
  "device.removal-code.view": "Viewed the removal code",
  "settings.agentprotection.on": "Turned agent protection on",
  "settings.agentprotection.off": "Turned agent protection off",
  "settings.twostep.required": "Made two-step sign-in compulsory",
  "settings.twostep.optional": "Made two-step sign-in optional",
  "remote.control": "Opened remote control (RustDesk)",
  "enrollment.token.create": "Made an install code",
  "enrollment.token.revoke": "Cancelled an install code",
  "ticket.create": "Opened a ticket",
  "ticket.update": "Updated a ticket",
  "employee.create": "Added an employee",
  "portal.invite": "Invited someone to the staff portal",
  "portal.account.activated": "Staff portal account activated",
  "portal.access.removed": "Removed staff portal access",
  "alert.rules.update": "Changed alert rules",
  "apitoken.create": "Made an API key",
  "apitoken.revoke": "Revoked an API key",
  "automation.create": "Added an automation",
  "automation.delete": "Deleted an automation",
  "automation.run": "Ran an automation",
  "report.save": "Saved a report",
  "report.update": "Changed a report",
  "report.delete": "Deleted a report",
  "report.export": "Downloaded a report",
  "export.devices": "Downloaded the device list",
  "export.audit": "Downloaded the audit log",
  "export.software": "Downloaded the software list",
  "export.changes": "Downloaded the change history",
  "security.approved_tools": "Changed approved remote tools",
  "settings.ai": "Changed AI assistant settings",
  "settings.helpdesk": "Changed helpdesk settings",
  "settings.sla": "Changed ticket deadlines",
  "settings.mailin": "Changed the helpdesk mailbox",
  "settings.m365": "Connected Microsoft 365",
  "settings.m365.removed": "Disconnected Microsoft 365",
  "m365.account.check": "Checked a Microsoft 365 account",
  "notification.create": "Added an alert channel",
  "notification.update": "Changed an alert channel",
  "notification.delete": "Deleted an alert channel",
  "notification.test": "Sent a test alert",
  "notification.smtp": "Changed email settings",
  "package.create": "Added an app to the library",
  "package.delete": "Removed an app from the library",
  "group.create": "Added a group",
  "group.delete": "Deleted a group",
  "ai.alert": "Asked the AI assistant to explain an alert",
  "ai.device": "Asked the AI assistant to summarise a computer",
  "ai.ticket": "Asked the AI assistant to draft a reply",
  "m365.account.block": "Blocked a Microsoft 365 sign-in",
  "m365.account.unblock": "Unblocked a Microsoft 365 sign-in",
  "m365.account.revoke": "Signed someone out of Microsoft 365 everywhere",
  "security.quick-scan": "Started Defender quick scans",
  "security.full-scan": "Started Defender full scans",
  "security.update-definitions": "Updated Defender definitions",
  "security.safe-dns": "Changed safe-browsing DNS",
  "security.block-sites": "Changed blocked websites",
  "security.block-apps": "Changed blocked apps",
  "security.app-report": "Ran the app blocking report",
  "security.clear-apps": "Stopped blocking apps",
};

export function actionLabel(action: string): string {
  if (ACTION[action]) return ACTION[action];
  const [head, ...rest] = action.split(".");
  const words = [...rest, head].join(" ").replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const KEY: Record<string, string> = { template: "", status: "", exitCode: "exit code", hostname: "", risk: "", parameters: "", reason: "reason", upn: "account", name: "", email: "", role: "role", token: "" };
const HIDE = new Set(["risk", "hostname", "token"]);
const TEMPLATE = (k: string) => k.replace(/-/g, " ");

function value(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "string") return v.length > 80 ? v.slice(0, 79) + "…" : v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(value).filter(Boolean).join(", ");
  if (typeof v === "object")
    return Object.entries(v as Record<string, unknown>)
      .map(([k, x]) => `${k} ${value(x)}`.trim())
      .filter(Boolean)
      .join(", ");
  return "";
}

/** One readable line from an entry's details, like "get computer info, succeeded, exit code 0". */
export function detailsText(details: unknown): string {
  if (!details || typeof details !== "object") return "";
  const d = details as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof d.template === "string") parts.push(TEMPLATE(d.template));
  if (typeof d.status === "string") parts.push(d.status.toLowerCase().replace(/_/g, " "));
  for (const [k, v] of Object.entries(d)) {
    if (k === "template" || k === "status" || HIDE.has(k)) continue;
    const text = value(v);
    if (!text) continue;
    const label = KEY[k] ?? k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
    parts.push(label ? `${label} ${text}` : text);
  }
  return parts.join(" · ");
}

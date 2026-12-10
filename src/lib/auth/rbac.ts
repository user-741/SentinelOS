export type Role = "ADMIN" | "TECHNICIAN" | "VIEWER" | "STAFF";

/**
 * Permission catalogue. Every privileged route checks one of these.
 * Later phases add remote, command and automation permissions here.
 */
export const PERMISSIONS = {
  "dashboard:view": ["ADMIN", "TECHNICIAN", "VIEWER"],
  "devices:view": ["ADMIN", "TECHNICIAN", "VIEWER"],
  "devices:update": ["ADMIN", "TECHNICIAN"],
  "devices:maintenance": ["ADMIN", "TECHNICIAN"],
  "devices:delete": ["ADMIN"],
  "groups:manage": ["ADMIN"],
  "employees:view": ["ADMIN", "TECHNICIAN", "VIEWER"],
  "employees:manage": ["ADMIN"],
  "audit:view": ["ADMIN"],
  "users:manage": ["ADMIN"],
  "enrollment:manage": ["ADMIN"],
  "alerts:view": ["ADMIN", "TECHNICIAN", "VIEWER"],
  "alerts:manage": ["ADMIN", "TECHNICIAN"],
  "alerts:configure": ["ADMIN"],
  "tickets:view": ["ADMIN", "TECHNICIAN", "VIEWER"],
  "tickets:manage": ["ADMIN", "TECHNICIAN"],
  "software:view": ["ADMIN", "TECHNICIAN", "VIEWER"],
  "reports:export": ["ADMIN", "TECHNICIAN"],
  "commands:view": ["ADMIN", "TECHNICIAN"],
  "commands:execute": ["ADMIN", "TECHNICIAN"],
  "commands:destructive": ["ADMIN"],
  "updates:view": ["ADMIN", "TECHNICIAN", "VIEWER"],
  "software:deploy": ["ADMIN", "TECHNICIAN"],
  "packages:manage": ["ADMIN"],
  "automation:view": ["ADMIN", "TECHNICIAN"],
  "automation:manage": ["ADMIN"],
  "notifications:manage": ["ADMIN"],
  "remote:connect": ["ADMIN", "TECHNICIAN"],
  "settings:manage": ["ADMIN"],
  /** Staff portal: raise and follow your own tickets. Nothing else. */
  "portal:use": ["STAFF"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | undefined | null, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export class AuthError extends Error {
  constructor(public status: 401 | 403, message: string) {
    super(message);
  }
}

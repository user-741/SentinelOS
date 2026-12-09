export type Role = "ADMIN" | "TECHNICIAN" | "VIEWER";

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
  "remote:session": ["ADMIN", "TECHNICIAN"],
  "commands:execute": ["ADMIN", "TECHNICIAN"],
  "commands:destructive": ["ADMIN"],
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

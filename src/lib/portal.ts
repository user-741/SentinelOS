import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth/session";

export const INVITE_DAYS = 7;

/** The signed-in staff member and the employee they are. Throws 401/403 for anyone else. */
export async function requireStaff() {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Not signed in");
  if (user.role !== "STAFF") throw new HttpError(403, "The staff portal is for staff accounts");
  const account = await prisma.user.findUnique({ where: { id: user.id }, select: { employeeId: true, employee: { select: { id: true, name: true, email: true, isActive: true } } } });
  if (!account?.employee || !account.employee.isActive) throw new HttpError(403, "Your portal access has been turned off. Contact IT.");
  return { user, employee: account.employee };
}

/** A staff member may only see tickets that are for them. */
export async function staffTicket(employeeId: string, ticketId: string) {
  const t = await prisma.ticket.findFirst({ where: { id: ticketId, requesterId: employeeId } });
  if (!t) throw new HttpError(404, "Ticket not found");
  return t;
}

export function newInviteToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: createHash("sha256").update(token).digest("hex") };
}
export const hashInvite = (token: string) => createHash("sha256").update(token).digest("hex");

/** "How much is this stopping you?" in staff words, mapped to a priority. Critical stays a technician's call. */
export const IMPACT = [
  { value: "HIGH", label: "I can't work at all" },
  { value: "MEDIUM", label: "It's slowing me down" },
  { value: "LOW", label: "It can wait" },
] as const;

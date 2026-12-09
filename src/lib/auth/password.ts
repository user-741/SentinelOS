import bcrypt from "bcryptjs";

const COST = 12;

export const PASSWORD_RULES = "At least 12 characters, with upper and lower case letters, a number and a symbol.";

export function validatePasswordStrength(pw: string): string | null {
  if (pw.length < 12) return "Password must be at least 12 characters.";
  if (pw.length > 128) return "Password must be at most 128 characters.";
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw)) return "Password needs upper and lower case letters.";
  if (!/[0-9]/.test(pw)) return "Password needs a number.";
  if (!/[^A-Za-z0-9]/.test(pw)) return "Password needs a symbol.";
  return null;
}

export function hashPassword(pw: string) {
  return bcrypt.hash(pw, COST);
}

export function verifyPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

let cachedDummy: string | null = null;
/** A throwaway hash compared against when the user does not exist, so login timing does not reveal valid emails. */
export function dummyHash() {
  cachedDummy ??= bcrypt.hashSync("sentinel-timing-equaliser", COST);
  return cachedDummy;
}

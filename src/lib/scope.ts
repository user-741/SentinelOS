import "server-only";
import { cookies } from "next/headers";
import { env } from "@/lib/env";

/**
 * Data scope. "production" shows only real enrolled devices; "simulated" shows only
 * demo devices. The two are never combined in one view.
 */
export type Scope = "production" | "simulated";
export const SCOPE_COOKIE = "sentinel_scope";

export async function getScope(): Promise<Scope> {
  if (!env().DEMO_MODE) return "production";
  const v = (await cookies()).get(SCOPE_COOKIE)?.value;
  return v === "simulated" ? "simulated" : "production";
}

export function scopeFilter(scope: Scope) {
  return { isSimulated: scope === "simulated" };
}

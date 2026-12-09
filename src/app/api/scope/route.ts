import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { requirePermission } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { SCOPE_COOKIE } from "@/lib/scope";

export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  await requirePermission("dashboard:view");
  const { scope } = await parseJson(req, z.object({ scope: z.enum(["production", "simulated"]) }));
  if (scope === "simulated" && !env().DEMO_MODE) throw new HttpError(400, "Demo mode is disabled");
  (await cookies()).set(SCOPE_COOKIE, scope, { httpOnly: true, sameSite: "lax", secure: env().COOKIE_SECURE, path: "/" });
  return NextResponse.json({ scope });
});

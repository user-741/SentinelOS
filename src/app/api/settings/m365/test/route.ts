import { NextResponse } from "next/server";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { requirePermission } from "@/lib/auth/session";
import { getM365, GraphError, m365Schema, testM365 } from "@/lib/m365";

/** Tries these settings (or the saved secret) without saving them. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  await requirePermission("settings:manage");
  const s = await parseJson(req, m365Schema);
  const clientSecret = s.clientSecret || (await getM365())?.clientSecret;
  try {
    return NextResponse.json({ message: await testM365({ ...s, clientSecret }) });
  } catch (e) {
    throw new HttpError(422, e instanceof GraphError ? e.message : "Couldn't connect to Microsoft 365.");
  }
});

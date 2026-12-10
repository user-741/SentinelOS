import { NextResponse } from "next/server";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { requirePermission } from "@/lib/auth/session";
import { getMailIn, mailInSchema, testMailbox } from "@/lib/mail-in";

/** Connects to the mailbox with these settings (or the saved password) without reading mail. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  await requirePermission("settings:manage");
  const s = await parseJson(req, mailInSchema);
  const password = s.password || (await getMailIn())?.password;
  try {
    return NextResponse.json({ message: await testMailbox({ ...s, password }) });
  } catch (e) {
    throw new HttpError(422, `Couldn't connect: ${e instanceof Error ? e.message : String(e)}`);
  }
});

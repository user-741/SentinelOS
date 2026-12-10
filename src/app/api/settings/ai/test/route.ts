import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, handler, HttpError, parseJson } from "@/lib/api";
import { requirePermission } from "@/lib/auth/session";
import { AiError, isPrivateUrl, listModels } from "@/lib/ai";

/** Connects to Ollama and lists the models it has. */
export const POST = handler(async (req: Request) => {
  assertSameOrigin(req);
  await requirePermission("settings:manage");
  const { url } = await parseJson(req, z.object({ url: z.string().trim().url().regex(/^https?:\/\//).max(200) }).strict());
  try {
    const models = await listModels(url);
    return NextResponse.json({ models, private: isPrivateUrl(url) });
  } catch (e) {
    throw new HttpError(422, e instanceof AiError ? e.message : "Couldn't reach Ollama.");
  }
});

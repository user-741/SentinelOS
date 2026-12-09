import { NextResponse } from "next/server";
import { handler } from "@/lib/api";
import { requirePermission } from "@/lib/auth/session";
import { getScope } from "@/lib/scope";
import { deviceListParams, listDevices } from "@/lib/queries/devices";

/** JSON inventory listing with the same filters as the Devices page. */
export const GET = handler(async (req: Request) => {
  await requirePermission("devices:view");
  const params = deviceListParams.parse(Object.fromEntries(new URL(req.url).searchParams));
  const result = await listDevices(await getScope(), params);
  return NextResponse.json(result);
});

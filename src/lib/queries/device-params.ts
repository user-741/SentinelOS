import { z } from "zod";

/** Query parameters accepted by the device inventory (page and API). */
export const deviceListParams = z.object({
  q: z.string().trim().max(100).optional().default(""),
  status: z.enum(["ALL", "ONLINE", "OFFLINE", "WARNING", "CRITICAL", "MAINTENANCE", "ATTENTION"]).optional().default("ALL"),
  os: z.string().max(100).optional().default(""),
  group: z.string().max(40).optional().default(""),
  tag: z.string().max(40).optional().default(""),
  compliance: z.enum(["ALL", "compliant", "at_risk", "unknown"]).optional().default("ALL"),
  sort: z.enum(["hostname", "status", "health", "lastSeen", "cpu", "memory", "disk"]).optional().default("hostname"),
  dir: z.enum(["asc", "desc"]).optional().default("asc"),
  page: z.coerce.number().int().min(1).max(10_000).optional().default(1),
});
export type DeviceListParams = z.infer<typeof deviceListParams>;

import "server-only";
import os from "node:os";

/** This computer's own IPv4 networks, for telling whether a PC is on the same network. */
export function localNetworks(): { address: string; prefix: number }[] {
  const out: { address: string; prefix: number }[] = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family !== "IPv4" || a.internal || !a.cidr) continue;
      out.push({ address: a.address, prefix: Number(a.cidr.split("/")[1]) });
    }
  }
  return out;
}

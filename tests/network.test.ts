import { describe, expect, it } from "vitest";
import { classify, remoteAddresses, sameNetwork } from "@/lib/network";
import { rdpState } from "@/lib/rdp";

const office = [{ address: "192.168.1.10", prefix: 24 }];

describe("addresses", () => {
  it("knows office, VPN and public addresses apart", () => {
    expect(classify({ ip: "192.168.1.50" })).toBe("lan");
    expect(classify({ ip: "10.2.3.4" })).toBe("lan");
    expect(classify({ ip: "100.101.102.103" })).toBe("vpn");
    expect(classify({ ip: "10.147.17.5", iface: "ZeroTier One [abc]" })).toBe("vpn");
    expect(classify({ ip: "10.8.0.2", iface: "wg0" })).toBe("vpn");
    expect(classify({ ip: "203.0.113.9" })).toBe("public");
    expect(classify({ ip: "169.254.1.1" })).toBe("other");
  });
  it("checks whether an address is on one of this computer's networks", () => {
    expect(sameNetwork("192.168.1.99", office)).toBe(true);
    expect(sameNetwork("192.168.2.99", office)).toBe(false);
  });
});

describe("which address Remote Desktop uses", () => {
  const pc = { ipAddress: "192.168.1.50", addresses: [{ ip: "192.168.1.50", iface: "Ethernet" }, { ip: "100.70.1.2", iface: "Tailscale" }], vpnName: "jane-laptop.tail1234.ts.net" };
  it("uses the office address when both are in the office", () => {
    const c = remoteAddresses({ ...pc, seenFrom: "192.168.1.50" }, office);
    expect(c[0]).toMatchObject({ address: "192.168.1.50", kind: "lan" });
    expect(c[1]).toMatchObject({ address: "jane-laptop.tail1234.ts.net", kind: "vpn" });
  });
  it("uses the VPN name when the PC is at home", () => {
    const home = { ...pc, ipAddress: "192.168.0.23", addresses: [{ ip: "192.168.0.23", iface: "Wi-Fi" }, { ip: "100.70.1.2", iface: "Tailscale" }] };
    const c = remoteAddresses({ ...home, seenFrom: "100.70.1.2" }, office);
    expect(c[0]).toMatchObject({ address: "jane-laptop.tail1234.ts.net", kind: "vpn" });
    expect(c[0].label).toContain("Tailscale");
  });
  it("uses the VPN when the PC last came in over it, even on a similar network", () => {
    expect(remoteAddresses({ ...pc, seenFrom: "100.70.1.2" }, office)[0].kind).toBe("vpn");
  });
  it("still works for older agents that only sent one address", () => {
    expect(remoteAddresses({ ipAddress: "192.168.1.50" }, office)).toEqual([expect.objectContaining({ address: "192.168.1.50", kind: "lan" })]);
  });
  it("warns about public addresses and lists them last", () => {
    const c = remoteAddresses({ ipAddress: "203.0.113.9", addresses: [{ ip: "203.0.113.9" }, { ip: "100.70.1.2", iface: "Tailscale" }] }, office);
    expect(c.map((x) => x.kind)).toEqual(["vpn", "public"]);
    expect(c[1].reason).toContain("never be open to the internet");
  });
  it("only Windows PCs get Remote Desktop here", () => {
    expect(rdpState({ osName: "Ubuntu 24.04", ipAddress: "192.168.1.5", posture: null, platform: "linux" }).available).toBe(false);
    const s = rdpState({ osName: "Windows 11 Pro", ipAddress: "192.168.1.5", posture: { remoteDesktop: { enabled: true, port: 3390 } } }, office);
    expect(s).toMatchObject({ available: true, enabled: true, port: 3390, address: "192.168.1.5" });
  });
});

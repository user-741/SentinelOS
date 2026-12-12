import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { RELAY_TUNNEL_CS } from "../prisma/relay-tunnel";
import { REMOTE_HELPER_CS } from "../prisma/remote-helper";
import { REMOTE_FORWARD_CS } from "../prisma/remote-forward";
import { rdpFile } from "../src/lib/rdp";
import { agentRelayUrl, normaliseRelayUrl, relayIdFromPin } from "../src/lib/relay-url";
import { relayIdOf } from "../desktop/src/relay-link";

describe("SentinelOS Relay", () => {
  it("accepts only a plain https address", () => {
    expect(normaliseRelayUrl("https://sentinelos-relay.latif.workers.dev/")).toBe("https://sentinelos-relay.latif.workers.dev");
    expect(normaliseRelayUrl(" https://relay.example.com:8443 ")).toBe("https://relay.example.com:8443");
    expect(normaliseRelayUrl("http://127.0.0.1:8787")).toBe("http://127.0.0.1:8787");
    for (const bad of ["http://relay.example.com", "ftp://x", "https://u:p@relay.example.com", "https://relay.example.com/path", "https://relay.example.com/?a=1", "not a url", ""]) expect(normaliseRelayUrl(bad)).toBeNull();
  });

  it("derives the same relay address in the console and the desktop app", () => {
    const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const spki = publicKey.export({ type: "spki", format: "der" });
    const pin = createHash("sha256").update(spki).digest("base64");
    expect(relayIdFromPin(pin)).toBe(relayIdOf(spki));
    expect(relayIdOf(spki)).toMatch(/^[0-9a-f]{32}$/);
    expect(agentRelayUrl("https://r.example.com", "ab".repeat(16))).toBe(`wss://r.example.com/agent/${"ab".repeat(16)}`);
  });

  it("the Windows agent and the remote control helper carry the same tunnel code", () => {
    const agent = fs.readFileSync(path.join(__dirname, "..", "public", "agent", "agent.ps1"), "utf8").replace(/\r/g, "");
    expect(agent).toContain(RELAY_TUNNEL_CS.replace(/\r/g, ""));
    expect(REMOTE_HELPER_CS).toContain(RELAY_TUNNEL_CS);
    expect(REMOTE_FORWARD_CS).toContain(RELAY_TUNNEL_CS);
  });

  it("Remote Desktop through SentinelOS points at this computer and doesn't reconnect on its own", () => {
    const f = rdpFile("127.0.0.1", 50123, { tunnel: true });
    expect(f).toContain("full address:s:127.0.0.1:50123");
    expect(f).toContain("autoreconnection enabled:i:0");
    expect(f).toContain("prompt for credentials:i:1");
    expect(rdpFile("10.0.0.5", 3389)).toContain("authentication level:i:2");
  });

  it.skipIf(!fs.existsSync("/usr/bin/mcs"))("the Remote Desktop forwarder compiles as C# 5", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fwd-"));
    fs.writeFileSync(path.join(dir, "f.cs"), REMOTE_FORWARD_CS);
    execFileSync("mcs", ["-langversion:5", "-target:library", `-out:${dir}/f.dll`, `${dir}/f.cs`], { encoding: "utf8" });
    expect(fs.existsSync(path.join(dir, "f.dll"))).toBe(true);
  });

  it.skipIf(!fs.existsSync("/usr/bin/mcs"))("the tunnel compiles as C# 5, as on Windows PowerShell 5.1", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tunnel-"));
    fs.writeFileSync(path.join(dir, "t.cs"), RELAY_TUNNEL_CS);
    execFileSync("mcs", ["-langversion:5", "-target:library", `-out:${dir}/t.dll`, `${dir}/t.cs`], { encoding: "utf8" });
    expect(fs.existsSync(path.join(dir, "t.dll"))).toBe(true);
  });
});

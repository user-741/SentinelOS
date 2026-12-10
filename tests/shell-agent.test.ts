import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildShellEnrollCommand } from "@/lib/agent-command";
import { SHELL_AGENT_VERSION } from "@/lib/agent-version";
import { shellJobLines } from "@/lib/shell-jobs";
import { UNIX_TEMPLATES } from "../prisma/command-templates-unix";
import { validateParams, type ParamSpec } from "@/lib/command-params";

const PIN = "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=";
const TOKEN = "set_abcdefghijklmnopqrstuvwx";

describe("Mac and Linux agent", () => {
  it("matches the version in agent.sh", () => {
    expect(/^AGENT_VERSION=(\S+)$/m.exec(readFileSync("public/agent/agent.sh", "utf8"))?.[1]).toBe(SHELL_AGENT_VERSION);
  });

  it("pins the console key in the install command", () => {
    const c = buildShellEnrollCommand({ urls: ["https://desk:47320", "https://192.168.1.5:47320"], fingerprint: "A".repeat(64), pubkey: PIN }, TOKEN);
    expect(c).toContain(`--pinnedpubkey 'sha256//${PIN}'`);
    expect(c).toContain("'https://desk:47320' 'https://192.168.1.5:47320'");
    expect(c).toContain(`--token '${TOKEN}' --pin '${PIN}'`);
    expect(c).toContain("sudo bash");
  });

  it("uses normal certificate checks for a public console", () => {
    const c = buildShellEnrollCommand({ urls: ["https://rmm.example.com"], fingerprint: null }, TOKEN);
    expect(c).not.toContain("-k ");
    expect(c).toContain("--pin ''");
  });

  it("refuses to build an unpinned command for a self-signed console", () => {
    expect(() => buildShellEnrollCommand({ urls: ["https://desk:47320"], fingerprint: "A".repeat(64) }, TOKEN)).toThrow();
    expect(() => buildShellEnrollCommand({ urls: ["https://desk:47320"], fingerprint: "A".repeat(64), pubkey: "x'; rm -rf /" }, TOKEN)).toThrow();
    expect(() => buildShellEnrollCommand({ urls: ["https://desk:47320"], fingerprint: null }, "set_x'; id")).toThrow();
  });

  it("sends jobs as base64 lines that nothing can break out of", () => {
    const out = shellJobLines([
      { id: "cmabcdefghijklmnopqrst", script: "echo hi\nrm -rf /tmp/x", timeoutSec: 60, parameters: { Folder: "/var/log\nJOB evil 1 x", "bad name": "x" } },
      { id: "BAD ID", script: "x", timeoutSec: 1, parameters: {} },
    ]);
    const lines = out.trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^JOB cmabcdefghijklmnopqrst 60 [A-Za-z0-9+/=]+$/);
    expect(Buffer.from(lines[0].split(" ")[3], "base64").toString()).toBe("echo hi\nrm -rf /tmp/x");
    expect(lines[1]).toMatch(/^P cmabcdefghijklmnopqrst FOLDER [A-Za-z0-9+/=]+$/);
    expect(shellJobLines([])).toBe("");
  });

  it("has Mac and Linux scripts that only read parameters from the environment", () => {
    expect(UNIX_TEMPLATES.length).toBeGreaterThanOrEqual(8);
    for (const t of UNIX_TEMPLATES) {
      expect(t.platforms?.every((p) => p === "linux" || p === "macos"), t.key).toBe(true);
      for (const p of t.parameters) {
        expect(t.script, t.key).toContain(`"$SENTINEL_${p.name.toUpperCase()}"`);
        expect(p.name).toMatch(/^[A-Za-z][A-Za-z0-9]*$/);
      }
      if (t.risk !== "READ_ONLY") expect(t.requiresConfirmation, t.key).toBe(true);
    }
  });

  it("keeps parameter patterns strict", () => {
    const svc = UNIX_TEMPLATES.find((t) => t.key === "unix-restart-service")!;
    expect(validateParams(svc.parameters as ParamSpec[], { Service: "cups" }).ok).toBe(true);
    expect(validateParams(svc.parameters as ParamSpec[], { Service: "-x; reboot" }).ok).toBe(false);
    const du = UNIX_TEMPLATES.find((t) => t.key === "unix-disk-usage")!;
    expect(validateParams(du.parameters as ParamSpec[], { Folder: "/home/jane" }).ok).toBe(true);
    expect(validateParams(du.parameters as ParamSpec[], { Folder: "/home/$(id)" }).ok).toBe(false);
  });

  it("scripts are plain ASCII with Unix line endings", () => {
    for (const f of ["agent.sh", "install.sh", "uninstall.sh"]) {
      const s = readFileSync(`public/agent/${f}`, "utf8");
      expect(/[^\x00-\x7f]/.test(s), f).toBe(false);
      expect(s.includes("\r"), f).toBe(false);
    }
  });
});

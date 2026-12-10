import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGENT_VERSION } from "@/lib/agent-version";

describe("agent version", () => {
  it("matches the version written in the agent script, or agents re-download it every minute", () => {
    const script = readFileSync("public/agent/agent.ps1", "utf8");
    expect(/\$AgentVersion = '([^']+)'/.exec(script)?.[1]).toBe(AGENT_VERSION);
  });
});

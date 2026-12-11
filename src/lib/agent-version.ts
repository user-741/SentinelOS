/**
 * The agent script's own version (public/agent/agent.ps1, $AgentVersion). Agents update themselves
 * when this changes, so it only changes when the script does, not with every app release.
 * tests/agent-version.test.ts keeps the two in step.
 */
export const AGENT_VERSION = "0.8.0";

/** The Mac and Linux agent's version (public/agent/agent.sh, AGENT_VERSION=). */
export const SHELL_AGENT_VERSION = "0.7.0";

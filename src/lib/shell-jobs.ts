/**
 * Jobs for the Mac and Linux agent in a line format a shell script can read without a JSON parser.
 * Every value is base64, so nothing in a script or parameter can break a line or be run by the agent's
 * own shell. Parameters reach the script only as environment variables (SENTINEL_<NAME>). Pure.
 *
 *   JOB <id> <timeoutSec> <base64 script>
 *   P <id> <NAME> <base64 value>
 */
export type ShellJob = { id: string; script: string; timeoutSec: number; parameters: unknown };

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

export function shellJobLines(jobs: ShellJob[]): string {
  const out: string[] = [];
  for (const j of jobs) {
    if (!/^[a-z0-9]{20,40}$/.test(j.id)) continue;
    out.push(`JOB ${j.id} ${Math.max(10, Math.min(86_400, Math.round(j.timeoutSec)))} ${b64(j.script)}`);
    const params = j.parameters && typeof j.parameters === "object" ? (j.parameters as Record<string, unknown>) : {};
    for (const [k, v] of Object.entries(params)) {
      if (!/^[A-Za-z][A-Za-z0-9]{0,40}$/.test(k) || v === null || v === undefined) continue;
      out.push(`P ${j.id} ${k.toUpperCase()} ${b64(String(v))}`);
    }
  }
  return out.join("\n") + (out.length ? "\n" : "");
}

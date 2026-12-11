/** Remote control with RustDesk: reading what "Set up remote control" reports. Pure, for tests. */

export const REMOTE_MARK = "SENTINELOS_REMOTE_CONTROL";

export type RemoteControlResult = { id: string; password: string; version: string | null };

/** The ID and password from the setup command's output, or null if it isn't there or looks wrong. */
export function parseRemoteControl(stdout: string | null): RemoteControlResult | null {
  if (!stdout) return null;
  const line = stdout.split(/\r?\n/).find((l) => l.startsWith(`${REMOTE_MARK} {`));
  if (!line) return null;
  try {
    const v = JSON.parse(line.slice(REMOTE_MARK.length + 1)) as { id?: unknown; password?: unknown; version?: unknown };
    const id = String(v.id ?? "");
    const password = String(v.password ?? "");
    if (!/^\d{6,12}$/.test(id) || !/^[A-Za-z0-9]{12,64}$/.test(password)) return null;
    return { id, password, version: typeof v.version === "string" && /^[\w.]{1,20}$/.test(v.version) ? v.version : null };
  } catch {
    return null;
  }
}

/** The command output as it's saved: the password line replaced, so it is only ever stored encrypted. */
export function redactRemoteControl(stdout: string): string {
  return stdout
    .split(/\r?\n/)
    .map((l) => (l.startsWith(`${REMOTE_MARK} {`) ? "(The password was saved, encrypted, in SentinelOS.)" : l))
    .join("\n");
}

/** RustDesk IDs are easier to read out in groups of three: 123 456 789. */
export const formatRustdeskId = (id: string) => id.replace(/(\d{3})(?=\d)/g, "$1 ");

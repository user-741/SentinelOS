/**
 * Builds the one-line PowerShell command an administrator runs on a computer to enrol it.
 * Pure function (no I/O) so it can be unit-tested.
 *
 * When the console uses a self-signed certificate (the desktop app), the command pins its
 * SHA-256 fingerprint: PowerShell only talks to a server presenting exactly that certificate,
 * so the token cannot be intercepted by anything else on the network.
 */
/** pubkey: base64 SHA-256 of the certificate's public key, for Mac and Linux (curl --pinnedpubkey). */
export type AgentEndpoint = { urls: string[]; fingerprint: string | null; pubkey?: string | null };

const FP_RE = /^[A-F0-9]{64}$/;
const TOKEN_RE = /^set_[A-Za-z0-9_-]{20,80}$/;
const URL_RE = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;
const PIN_RE = /^[A-Za-z0-9+/]{43}=$/;

export function buildEnrollCommand(endpoint: AgentEndpoint, token: string): string {
  if (!TOKEN_RE.test(token)) throw new Error("Invalid enrollment token format");
  const urls = endpoint.urls.filter((u) => URL_RE.test(u));
  if (urls.length === 0) throw new Error("No agent address is configured");
  if (endpoint.fingerprint !== null && !FP_RE.test(endpoint.fingerprint)) throw new Error("Invalid certificate fingerprint");
  const list = urls.map((u) => `'${u}'`).join(",");
  const pin = endpoint.fingerprint
    ? `$fp='${endpoint.fingerprint}';[Net.ServicePointManager]::ServerCertificateValidationCallback={param($a,$c)([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($c.GetRawCertData())) -replace '-') -eq $fp};`
    : `$fp='';`;
  return (
    `[Net.ServicePointManager]::SecurityProtocol='Tls12';${pin}` +
    `$u=@(${list});$s=$null;foreach($x in $u){try{$s=(New-Object Net.WebClient).DownloadString("$x/agent/install.ps1");$h=$x;break}catch{}};` +
    `if(-not $s){Write-Host 'Could not reach SentinelOS. Is it open on the other computer, and are both on the same network?' -ForegroundColor Red}` +
    `else{& ([scriptblock]::Create($s)) -Servers $u -Token '${token}' -Fingerprint $fp}`
  );
}

/** A .cmd file with the same command, for copying to the computer on a USB stick or by email. */
export function buildEnrollCmdFile(endpoint: AgentEndpoint, token: string): string {
  const ps = buildEnrollCommand(endpoint, token).replace(/"/g, '\\"');
  return [
    "@echo off",
    "rem SentinelOS agent installer. Right-click this file and choose 'Run as administrator'.",
    "net session >nul 2>&1 || (echo Please right-click this file and choose 'Run as administrator'. & pause & exit /b 1)",
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "${ps}"`,
    "echo.",
    "pause",
    "",
  ].join("\r\n");
}

/**
 * The same for Mac and Linux: one line for Terminal. It downloads install.sh with curl, pinned to
 * the console's public key when it uses a self-signed certificate, and runs it with sudo.
 */
export function buildShellEnrollCommand(endpoint: AgentEndpoint, token: string): string {
  if (!TOKEN_RE.test(token)) throw new Error("Invalid enrollment token format");
  const urls = endpoint.urls.filter((u) => URL_RE.test(u));
  if (urls.length === 0) throw new Error("No agent address is configured");
  const pin = endpoint.fingerprint ? endpoint.pubkey ?? "" : "";
  if (endpoint.fingerprint && !PIN_RE.test(pin)) throw new Error("This console's certificate key is missing, so Mac and Linux can't enrol safely");
  const tls = pin ? `-k --pinnedpubkey 'sha256//${pin}'` : "";
  return (
    `f=$(mktemp) && s= && for u in ${urls.map((u) => `'${u}'`).join(" ")}; do curl -fsS --max-time 15 ${tls} "$u/agent/install.sh" -o "$f" && s=$u && break; done; ` +
    `if [ -n "$s" ]; then sudo bash "$f" --servers '${urls.join(",")}' --token '${token}' --pin '${pin}'; else echo 'Could not reach SentinelOS. Is it open on the other computer, and are both on the same network?'; fi; rm -f "$f"`
  ).replace(/ {2,}/g, " ");
}

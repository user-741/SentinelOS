/**
 * Approved commands for patching, software deployment, maintenance and Remote Desktop.
 * Same safety model as command-templates.ts: fixed script text, typed parameters, validated on
 * the server and again on the PC. Commands with a time limit of 5 minutes or more run in the
 * background on the PC, so it keeps checking in while they work.
 *
 * Scripts avoid PowerShell backticks and "${" so they can live in JavaScript template strings.
 */
import type { TemplateSeed } from "./command-templates";
import { REMOTE_HELPER_CS } from "./remote-helper";
import { REMOTE_FORWARD_CS } from "./remote-forward";

const WU_SEARCH = "IsInstalled=0 and IsHidden=0 and Type='Software'";

/** Finds winget.exe, including when running as SYSTEM (where it isn't on PATH). */
const FIND_WINGET = String.raw`function Find-Winget {
  $c = Get-Command winget.exe -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $base = Join-Path $env:ProgramFiles 'WindowsApps'
  $dirs = Get-ChildItem -Path $base -Filter 'Microsoft.DesktopAppInstaller_*_x64__8wekyb3d8bbwe' -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending
  foreach ($d in $dirs) { $p = Join-Path $d.FullName 'winget.exe'; if (Test-Path $p) { return $p } }
  return $null
}
$winget = Find-Winget
if (-not $winget) { Write-Error -ErrorAction Continue -Message 'winget (App Installer) is not available on this PC. Install App Installer from the Microsoft Store, or use an MSI package instead.'; exit 2 }`;

export const MORE_TEMPLATES: TemplateSeed[] = [
  /* ---------- Windows updates ---------- */
  {
    key: "scan-windows-updates",
    name: "Check for Windows updates",
    description: "Asks Windows Update which updates this PC is missing. Installs nothing. Can take several minutes.",
    script: String.raw`$ErrorActionPreference = 'Stop'
try {
  $session = New-Object -ComObject Microsoft.Update.Session
  $session.ClientApplicationID = 'SentinelOS'
  $result = $session.CreateUpdateSearcher().Search("${WU_SEARCH}")
  $list = @()
  foreach ($u in $result.Updates) {
    $cats = @($u.Categories | ForEach-Object { [string]$_.Name })
    $kb = $null
    if ($u.KBArticleIDs.Count -gt 0) { $kb = 'KB' + [string]$u.KBArticleIDs.Item(0) }
    $list += [pscustomobject]@{ id = [string]$u.Identity.UpdateID; kb = $kb; title = [string]$u.Title; severity = [string]$u.MsrcSeverity; categories = $cats; sizeBytes = [int64]$u.MaxDownloadSize }
  }
  [pscustomobject]@{ scannedAt = (Get-Date).ToUniversalTime().ToString('o'); count = $list.Count; updates = @($list) } | ConvertTo-Json -Depth 5 -Compress
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Windows Update scan failed: ' + $_.Exception.Message); exit 1 }`,
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 1800,
    requiresConfirmation: false,
  },
  {
    key: "install-windows-updates",
    name: "Install Windows updates",
    description: "Creates a restore point if System Restore is on, then downloads and installs missing updates through Windows Update. Feature upgrades and drivers are never included. Can restart the PC with a 10-minute warning.",
    script: String.raw`param([string]$Scope = 'Security', [string]$Restart = 'Never', [string]$KB = '')
$ErrorActionPreference = 'Stop'
# A restore point first, so there's a way back if an update causes trouble. Windows allows one a day.
$rp = 'not available (System Restore is off on this PC, or one was made in the last 24 hours)'
try { Checkpoint-Computer -Description 'Before SentinelOS installed Windows updates' -RestorePointType MODIFY_SETTINGS -ErrorAction Stop; $rp = 'created' } catch { }
try {
  $session = New-Object -ComObject Microsoft.Update.Session
  $session.ClientApplicationID = 'SentinelOS'
  $result = $session.CreateUpdateSearcher().Search("${WU_SEARCH}")
  $pick = New-Object -ComObject Microsoft.Update.UpdateColl
  foreach ($u in $result.Updates) {
    $cats = @($u.Categories | ForEach-Object { [string]$_.Name })
    $kbs = @($u.KBArticleIDs | ForEach-Object { 'KB' + [string]$_ })
    if ($cats -contains 'Upgrades') { continue }
    $take = $false
    if ($KB) { $take = $kbs -contains $KB }
    elseif ($Scope -eq 'All') { $take = $true }
    elseif ($Scope -eq 'SecurityAndCritical') { $take = ($cats -contains 'Security Updates') -or ($cats -contains 'Critical Updates') -or ($cats -contains 'Definition Updates') }
    else { $take = ($cats -contains 'Security Updates') -or ($cats -contains 'Definition Updates') }
    if ($take) {
      if (-not $u.EulaAccepted) { $u.AcceptEula() }
      [void]$pick.Add($u)
    }
  }
  if ($pick.Count -eq 0) {
    [pscustomobject]@{ installed = @(); failed = @(); rebootRequired = $false; restartScheduled = $false; restorePoint = $rp; message = 'No matching updates to install' } | ConvertTo-Json -Depth 4 -Compress
    exit 0
  }
  $dl = $session.CreateUpdateDownloader()
  $dl.Updates = $pick
  [void]$dl.Download()
  $ready = New-Object -ComObject Microsoft.Update.UpdateColl
  $failed = @()
  foreach ($u in $pick) {
    $kb = $null
    if ($u.KBArticleIDs.Count -gt 0) { $kb = 'KB' + [string]$u.KBArticleIDs.Item(0) }
    if ($u.IsDownloaded) { [void]$ready.Add($u) } else { $failed += [pscustomobject]@{ kb = $kb; title = [string]$u.Title; resultCode = -1; error = 'Download failed' } }
  }
  $installed = @()
  $reboot = $false
  if ($ready.Count -gt 0) {
    $inst = $session.CreateUpdateInstaller()
    $inst.Updates = $ready
    $res = $inst.Install()
    $reboot = [bool]$res.RebootRequired
    for ($i = 0; $i -lt $ready.Count; $i++) {
      $u = $ready.Item($i)
      $r = $res.GetUpdateResult($i)
      $kb = $null
      if ($u.KBArticleIDs.Count -gt 0) { $kb = 'KB' + [string]$u.KBArticleIDs.Item(0) }
      $o = [pscustomobject]@{ kb = $kb; title = [string]$u.Title; resultCode = [int]$r.ResultCode }
      if ($r.ResultCode -eq 2 -or $r.ResultCode -eq 3) { $installed += $o } else { $failed += $o }
    }
  }
  $scheduled = $false
  if ($reboot -and $Restart -eq 'IfNeeded') {
    & shutdown.exe /r /t 600 /c 'Your IT team installed Windows updates. This PC will restart in 10 minutes. Please save your work.'
    $scheduled = $true
  }
  [pscustomobject]@{ installed = @($installed); failed = @($failed); rebootRequired = $reboot; restartScheduled = $scheduled; restorePoint = $rp } | ConvertTo-Json -Depth 4 -Compress
  if ($failed.Count -gt 0 -and $installed.Count -eq 0) { exit 1 }
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Installing updates failed: ' + $_.Exception.Message); exit 1 }`,
    parameters: [
      { name: "Scope", type: "enum", values: ["Security", "SecurityAndCritical", "All"], required: true, description: "Which updates" },
      { name: "Restart", type: "enum", values: ["Never", "IfNeeded"], required: true, description: "Restart afterwards" },
      { name: "KB", type: "string", pattern: "^KB[0-9]{6,8}$", required: false, description: "One update only (KB number)" },
    ],
    risk: "DISRUPTIVE",
    timeoutSec: 10800,
    requiresConfirmation: true,
  },

  /* ---------- Software ---------- */
  {
    key: "install-winget-package",
    name: "Install an app (winget)",
    description: "Installs an app for all users from the winget community repository, silently.",
    script: String.raw`param([Parameter(Mandatory)][string]$PackageId, [string]$Version = '')
$ErrorActionPreference = 'Continue'
${FIND_WINGET}
function Invoke-Install([bool]$Machine) {
  $a = @('install', '--id', $PackageId, '--exact', '--source', 'winget', '--silent', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity')
  if ($Machine) { $a += @('--scope', 'machine') }
  if ($Version) { $a += @('--version', $Version) }
  $o = & $winget @a 2>&1 | Out-String
  return @{ out = $o; code = $LASTEXITCODE }
}
$r = Invoke-Install $true
if ($r.code -ne 0 -and $r.out -match 'No applicable installer') { $r = Invoke-Install $false }
Write-Output $r.out
if ($r.code -eq 0 -or $r.out -match 'already installed') { exit 0 }
Write-Error -ErrorAction Continue -Message ('winget finished with code ' + $r.code)
exit 1`,
    parameters: [
      { name: "PackageId", type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9.+_-]{1,99}$", required: true, description: "winget package ID" },
      { name: "Version", type: "string", pattern: "^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$", required: false, description: "Version (blank for latest)" },
    ],
    risk: "DISRUPTIVE",
    timeoutSec: 3600,
    requiresConfirmation: true,
  },
  {
    key: "uninstall-winget-package",
    name: "Remove an app (winget)",
    description: "Uninstalls an app that winget can identify, silently.",
    script: String.raw`param([Parameter(Mandatory)][string]$PackageId)
$ErrorActionPreference = 'Continue'
${FIND_WINGET}
$o = & $winget uninstall --id $PackageId --exact --silent --accept-source-agreements --disable-interactivity 2>&1 | Out-String
$code = $LASTEXITCODE
Write-Output $o
if ($code -eq 0) { exit 0 }
if ($o -match 'No installed package found') { Write-Output 'Already not installed.'; exit 0 }
Write-Error -ErrorAction Continue -Message ('winget finished with code ' + $code)
exit 1`,
    parameters: [{ name: "PackageId", type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9.+_-]{1,99}$", required: true, description: "winget package ID" }],
    risk: "DESTRUCTIVE",
    timeoutSec: 1800,
    requiresConfirmation: true,
  },
  {
    key: "install-msi",
    name: "Install an MSI package",
    description: "Downloads an MSI over HTTPS, checks its SHA-256, then installs it silently. Nothing is installed if the file doesn't match.",
    script: String.raw`param([Parameter(Mandatory)][string]$Url, [Parameter(Mandatory)][string]$Sha256)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$dir = Join-Path $env:ProgramData 'SentinelOS\Agent\downloads'
New-Item -ItemType Directory -Path $dir -Force | Out-Null
$file = Join-Path $dir ([guid]::NewGuid().ToString() + '.msi')
try {
  (New-Object Net.WebClient).DownloadFile($Url, $file)
  $hash = (Get-FileHash -Path $file -Algorithm SHA256).Hash
  if ($hash -ne $Sha256.ToUpperInvariant()) { Write-Error -ErrorAction Continue -Message ('The downloaded file does not match the expected SHA-256 (it is ' + $hash + '). Nothing was installed.'); exit 3 }
  $log = $file + '.log'
  $p = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\msiexec.exe') -ArgumentList @('/i', ('"' + $file + '"'), '/qn', '/norestart', '/l*v', ('"' + $log + '"')) -Wait -PassThru
  $code = $p.ExitCode
  [pscustomobject]@{ exitCode = $code; rebootRequired = ($code -eq 3010 -or $code -eq 1641) } | ConvertTo-Json -Compress
  if ($code -eq 0 -or $code -eq 3010 -or $code -eq 1641) { exit 0 }
  if (Test-Path $log) { Write-Error -ErrorAction Continue -Message (Get-Content $log -Tail 30 | Out-String) }
  exit 1
} finally {
  Remove-Item $file -Force -ErrorAction SilentlyContinue
}`,
    parameters: [
      { name: "Url", type: "string", pattern: "^https://[^\\s\"'<>]{4,2000}$", required: true, description: "HTTPS link to the .msi file" },
      { name: "Sha256", type: "string", pattern: "^[A-Fa-f0-9]{64}$", required: true, description: "SHA-256 of the file" },
    ],
    risk: "DISRUPTIVE",
    timeoutSec: 3600,
    requiresConfirmation: true,
  },
  {
    key: "uninstall-msi",
    name: "Remove an MSI package",
    description: "Uninstalls an MSI-installed app by its product code, silently.",
    script: String.raw`param([Parameter(Mandatory)][string]$ProductCode)
$ErrorActionPreference = 'Stop'
$p = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\msiexec.exe') -ArgumentList @('/x', $ProductCode, '/qn', '/norestart') -Wait -PassThru
$code = $p.ExitCode
[pscustomobject]@{ exitCode = $code; rebootRequired = ($code -eq 3010 -or $code -eq 1641); notInstalled = ($code -eq 1605) } | ConvertTo-Json -Compress
if ($code -eq 0 -or $code -eq 3010 -or $code -eq 1641 -or $code -eq 1605) { exit 0 }
exit 1`,
    parameters: [{ name: "ProductCode", type: "string", pattern: "^\\{[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\\}$", required: true, description: "MSI product code" }],
    risk: "DESTRUCTIVE",
    timeoutSec: 1800,
    requiresConfirmation: true,
  },

  /* ---------- Maintenance ---------- */
  {
    key: "clean-disk",
    name: "Free up disk space",
    description: "Deletes temporary files older than 7 days (Windows and every user), empties the Recycle Bin and clears the Delivery Optimization cache. Reports the space freed.",
    script: String.raw`$ErrorActionPreference = 'Continue'
$drive = $env:SystemDrive
$before = (Get-CimInstance Win32_LogicalDisk -Filter ("DeviceID='" + $drive + "'")).FreeSpace
$cutoff = (Get-Date).AddDays(-7)
$folders = @((Join-Path $env:SystemRoot 'Temp'))
foreach ($u in @(Get-ChildItem (Join-Path $drive 'Users') -Directory -ErrorAction SilentlyContinue)) { $t = Join-Path $u.FullName 'AppData\Local\Temp'; if (Test-Path $t) { $folders += $t } }
$removed = 0
foreach ($f in $folders) {
  Get-ChildItem -Path $f -Recurse -Force -File -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -lt $cutoff } | ForEach-Object { try { Remove-Item $_.FullName -Force -ErrorAction Stop; $removed++ } catch { } }
}
try { Clear-RecycleBin -Force -ErrorAction Stop } catch { }
try { Delete-DeliveryOptimizationCache -Force -ErrorAction Stop } catch { }
$after = (Get-CimInstance Win32_LogicalDisk -Filter ("DeviceID='" + $drive + "'")).FreeSpace
[pscustomobject]@{ filesRemoved = $removed; freedGB = [math]::Round(($after - $before) / 1GB, 2); freeGB = [math]::Round($after / 1GB, 1) } | ConvertTo-Json -Compress
exit 0`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 1800,
    requiresConfirmation: true,
  },

  /* ---------- Remote control (built in) ---------- */
  {
    key: "remote-control-session",
    name: "Remote control session",
    description: "Shares the signed-in user's screen with a technician in SentinelOS and lets them use the mouse and keyboard. The user always sees a banner saying who is viewing, with a Stop sharing button. Started from Remote access, not run by hand. Nothing is installed.",
    script: String.raw`param([Parameter(Mandatory = $true)][string]$Token, [string]$Technician = 'your IT team')
$ErrorActionPreference = 'Stop'
# The screen belongs to whoever is signed in at the PC. Without someone signed in there is nothing to share.
$user = (Get-CimInstance Win32_ComputerSystem).UserName
if (-not $user) { Write-Error -ErrorAction Continue -Message "Nobody is signed in on this PC, so there's no screen to share. Ask the user to sign in, then try again."; exit 6 }
$agentDir = Join-Path $env:ProgramData 'SentinelOS\Agent'
$cfg = Get-Content (Join-Path $agentDir 'config.json') -Raw | ConvertFrom-Json
$server = ''
try { $server = [string](Get-Content (Join-Path $agentDir 'state.json') -Raw | ConvertFrom-Json).server } catch { }
if (-not $server -or $server -notmatch '^https://') { $server = [string]@($cfg.servers)[0] }
$url = ($server.TrimEnd('/') -replace '^https://', 'wss://') + '/remote/agent'
# Away from the console's network, the helper goes through the SentinelOS Relay (TLS still pinned to the console).
$relay = if ($cfg.relay) { [string]$cfg.relay } else { '' }
# A folder only this user (and SYSTEM and administrators) can open, removed when the session ends.
$base = Join-Path $env:ProgramData 'SentinelOS-Remote'
$dir = Join-Path $base ([guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir -Force | Out-Null
& icacls.exe $base /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' /C /Q | Out-Null
& icacls.exe $dir /grant ($user + ':(OI)(CI)M') /C /Q | Out-Null
# Names travel with underscores for spaces (parameters never contain spaces).
@{ url = $url; relay = $relay; token = $Token; pin = [string]$cfg.fingerprint; technician = ($Technician -replace '_', ' '); max = 60 } | ConvertTo-Json -Compress | Set-Content -Path (Join-Path $dir 'session.json') -Encoding UTF8
$code = @'
${REMOTE_HELPER_CS}
'@
Set-Content -Path (Join-Path $dir 'helper.cs') -Value $code -Encoding UTF8
$helper = @'
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$s = Get-Content (Join-Path $dir 'session.json') -Raw | ConvertFrom-Json
Remove-Item (Join-Path $dir 'session.json') -Force
try {
  Add-Type -TypeDefinition (Get-Content (Join-Path $dir 'helper.cs') -Raw) -ReferencedAssemblies System.Windows.Forms, System.Drawing
  $r = [SentinelRemote]::Run([string]$s.url, [string]$s.relay, [string]$s.token, [string]$s.pin, [string]$s.technician, [int]$s.max)
} catch { $r = 'Error: ' + $_.Exception.Message }
Set-Content -Path (Join-Path $dir 'result.txt') -Value $r -Encoding UTF8
'@
Set-Content -Path (Join-Path $dir 'helper.ps1') -Value $helper -Encoding UTF8
# Run the helper as that user, on their desktop, for at most an hour.
$name = 'SentinelOS Remote Session'
$file = Join-Path $dir 'helper.ps1'
$action = New-ScheduledTaskAction -Execute (Join-Path $PSHOME 'powershell.exe') -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $file + '"')
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 65)
Register-ScheduledTask -TaskName $name -Action $action -Principal $principal -Settings $settings -Force | Out-Null
try {
  Start-ScheduledTask -TaskName $name
  $deadline = (Get-Date).AddMinutes(64)
  Start-Sleep -Seconds 3
  while ((Get-Date) -lt $deadline) {
    if ((Get-ScheduledTask -TaskName $name).State -ne 'Running') { break }
    Start-Sleep -Seconds 2
  }
} finally {
  Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
}
$result = ''
try { $result = ([string](Get-Content (Join-Path $dir 'result.txt') -Raw)).Trim() } catch { }
Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
if (-not $result) { $result = "Error: the screen-sharing helper didn't report back." }
$result
if ($result -like 'Error:*') { exit 1 }
exit 0`,
    parameters: [
      { name: "Token", type: "string", pattern: "^[A-Za-z0-9_.-]{40,600}$", required: true, description: "One-time pass for this session" },
      { name: "Technician", type: "string", pattern: "^[A-Za-z0-9_.-]{1,60}$", required: false, description: "Who is viewing, shown to the user (underscores for spaces)" },
    ],
    risk: "DISRUPTIVE",
    timeoutSec: 3900,
    // Confirmed in its own dialog, which also asks for the reason.
    requiresConfirmation: true,
  },
  {
    key: "remote-desktop-session",
    name: "Remote Desktop session",
    description: "Lets a technician use Windows Remote Desktop to reach this PC through SentinelOS, on any network, with nothing opened to the network. Passes data only to this PC's own Remote Desktop service; Windows sign-in is still required. Started from Remote access, not run by hand.",
    script: String.raw`param([Parameter(Mandatory = $true)][string]$Token, [string]$Port = '3389')
$ErrorActionPreference = 'Stop'
$ts = 'HKLM:\System\CurrentControlSet\Control\Terminal Server'
if ((Get-ItemProperty -Path $ts -Name fDenyTSConnections).fDenyTSConnections -ne 0) { Write-Error -ErrorAction Continue -Message 'Remote Desktop is turned off on this PC. Run Turn on Remote Desktop first.'; exit 2 }
$agentDir = Join-Path $env:ProgramData 'SentinelOS\Agent'
$cfg = Get-Content (Join-Path $agentDir 'config.json') -Raw | ConvertFrom-Json
$server = ''
try { $server = [string](Get-Content (Join-Path $agentDir 'state.json') -Raw | ConvertFrom-Json).server } catch { }
if (-not $server -or $server -notmatch '^https://') { $server = [string]@($cfg.servers)[0] }
# Away from the console's network it goes through the SentinelOS Relay (TLS still pinned to the console).
$relay = if ($cfg.relay) { [string]$cfg.relay } else { '' }
$code = @'
${REMOTE_FORWARD_CS}
'@
Add-Type -TypeDefinition $code
try {
  $result = [SentinelForward]::Run($server, $relay, $Token, [string]$cfg.fingerprint, [int]$Port, 60)
} catch {
  $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }
  Write-Error -ErrorAction Continue -Message ('Remote Desktop through SentinelOS stopped: ' + $e.Message); exit 1
}
$result
exit 0`,
    parameters: [
      { name: "Token", type: "string", pattern: "^[A-Za-z0-9_.-]{40,600}$", required: true, description: "One-time pass for this session" },
      { name: "Port", type: "string", pattern: "^[0-9]{1,5}$", required: false, description: "This PC's Remote Desktop port" },
    ],
    risk: "DISRUPTIVE",
    timeoutSec: 3900,
    requiresConfirmation: true,
  },
  /* ---------- Remote Desktop ---------- */
  {
    key: "enable-remote-desktop",
    name: "Turn on Remote Desktop",
    description: "Allows Remote Desktop connections with Network Level Authentication and opens the Remote Desktop firewall rules. Not available on Windows Home.",
    script: String.raw`$ErrorActionPreference = 'Stop'
$os = (Get-CimInstance Win32_OperatingSystem).Caption
if ($os -match 'Home') { Write-Error -ErrorAction Continue -Message ($os + " can't accept Remote Desktop connections. Use Remote control in SentinelOS instead."); exit 2 }
$ts = 'HKLM:\System\CurrentControlSet\Control\Terminal Server'
Set-ItemProperty -Path $ts -Name fDenyTSConnections -Value 0
Set-ItemProperty -Path ($ts + '\WinStations\RDP-Tcp') -Name UserAuthentication -Value 1
Enable-NetFirewallRule -Group '@FirewallAPI.dll,-28752'
$port = (Get-ItemProperty -Path ($ts + '\WinStations\RDP-Tcp') -Name PortNumber).PortNumber
[pscustomobject]@{ enabled = $true; nla = $true; port = [int]$port; edition = $os } | ConvertTo-Json -Compress
exit 0`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 60,
    requiresConfirmation: true,
  },
  {
    key: "disable-remote-desktop",
    name: "Turn off Remote Desktop",
    description: "Stops this PC accepting Remote Desktop connections and closes the Remote Desktop firewall rules. Anyone connected is disconnected.",
    script: String.raw`$ErrorActionPreference = 'Stop'
Set-ItemProperty -Path 'HKLM:\System\CurrentControlSet\Control\Terminal Server' -Name fDenyTSConnections -Value 1
Disable-NetFirewallRule -Group '@FirewallAPI.dll,-28752'
[pscustomobject]@{ enabled = $false } | ConvertTo-Json -Compress
exit 0`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 60,
    requiresConfirmation: true,
  },
];

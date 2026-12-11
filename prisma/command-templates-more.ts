/**
 * Approved commands for patching, software deployment, maintenance and Remote Desktop.
 * Same safety model as command-templates.ts: fixed script text, typed parameters, validated on
 * the server and again on the PC. Commands with a time limit of 5 minutes or more run in the
 * background on the PC, so it keeps checking in while they work.
 *
 * Scripts avoid PowerShell backticks and "${" so they can live in JavaScript template strings.
 */
import type { TemplateSeed } from "./command-templates";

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

  /* ---------- Remote control (RustDesk) ---------- */
  {
    key: "setup-remote-control",
    name: "Set up remote control",
    description: "Installs RustDesk 1.5.0 (free and open source) so you can see and control this PC from anywhere, on every Windows edition including Home. The download is checked against its known fingerprint and its publisher's signature. Sets a new random password, which SentinelOS keeps encrypted. Running it again changes the password.",
    script: String.raw`$ErrorActionPreference = 'Stop'
# RustDesk 1.5.0 from RustDesk's own GitHub releases. Only this exact file is installed: its SHA-256
# must match, and it must carry a valid signature from its publisher (PURSLANE).
$url = 'https://github.com/rustdesk/rustdesk/releases/download/1.5.0/rustdesk-1.5.0-x86_64.exe'
$sha = '8555777215510D83D2D61C9DC984E4FCC838BD7E79F9D18A42585431F5E8BB47'
$exe = Join-Path $env:ProgramFiles 'RustDesk\rustdesk.exe'
if (-not (Test-Path $exe)) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $setup = Join-Path $env:TEMP 'sentinelos-rustdesk-setup.exe'
  (New-Object Net.WebClient).DownloadFile($url, $setup)
  if ((Get-FileHash $setup -Algorithm SHA256).Hash -ne $sha) { Remove-Item $setup -Force; Write-Error -ErrorAction Continue -Message 'The RustDesk download did not match the expected file, so it was not installed.'; exit 3 }
  $sig = Get-AuthenticodeSignature $setup
  if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=PURSLANE') { Remove-Item $setup -Force; Write-Error -ErrorAction Continue -Message 'The RustDesk download is not signed by its publisher, so it was not installed.'; exit 3 }
  Start-Process -FilePath $setup -ArgumentList '--silent-install' -Wait
  Remove-Item $setup -Force -ErrorAction SilentlyContinue
}
for ($i = 0; $i -lt 40; $i++) {
  $svc = Get-Service -Name RustDesk -ErrorAction SilentlyContinue
  if ((Test-Path $exe) -and $svc -and $svc.Status -eq 'Running') { break }
  if ($svc) { Start-Service -Name RustDesk -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 3
}
if (-not (Test-Path $exe)) { Write-Error -ErrorAction Continue -Message 'RustDesk did not install.'; exit 4 }
# A new random password for unattended access (20 characters, nothing easily confused).
$chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
$bytes = New-Object byte[] 20
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$pw = -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
& $exe --password $pw | Out-Null
$id = ''
for ($i = 0; $i -lt 20 -and $id -notmatch '^\d{6,12}$'; $i++) {
  Start-Sleep -Seconds 3
  $id = ((& $exe --get-id | Out-String) -replace '\s', '')
}
if ($id -notmatch '^\d{6,12}$') { Write-Error -ErrorAction Continue -Message 'RustDesk is installed but did not report its ID yet. Run this again in a minute.'; exit 5 }
$version = (Get-Item $exe).VersionInfo.ProductVersion
"Remote control is ready. RustDesk ID: $id"
'SENTINELOS_REMOTE_CONTROL ' + (@{ id = $id; password = $pw; version = [string]$version } | ConvertTo-Json -Compress)
exit 0`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 600,
    requiresConfirmation: true,
  },
  {
    key: "remove-remote-control",
    name: "Remove remote control",
    description: "Uninstalls RustDesk from this PC, so it can no longer be controlled remotely with it.",
    script: String.raw`$ErrorActionPreference = 'Stop'
$exe = Join-Path $env:ProgramFiles 'RustDesk\rustdesk.exe'
if (Test-Path $exe) {
  & $exe --uninstall | Out-Null
  for ($i = 0; $i -lt 20 -and (Get-Service -Name RustDesk -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Seconds 3 }
}
if (Get-Service -Name RustDesk -ErrorAction SilentlyContinue) { Write-Error -ErrorAction Continue -Message 'RustDesk is still installed. Remove it from Settings, Apps on the PC.'; exit 4 }
'Remote control removed.'
'SENTINELOS_REMOTE_CONTROL_REMOVED'
exit 0`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 180,
    requiresConfirmation: true,
  },
  /* ---------- Remote Desktop ---------- */
  {
    key: "enable-remote-desktop",
    name: "Turn on Remote Desktop",
    description: "Allows Remote Desktop connections with Network Level Authentication and opens the Remote Desktop firewall rules. Not available on Windows Home.",
    script: String.raw`$ErrorActionPreference = 'Stop'
$os = (Get-CimInstance Win32_OperatingSystem).Caption
if ($os -match 'Home') { Write-Error -ErrorAction Continue -Message ($os + " can't accept Remote Desktop connections. Use Remote control (RustDesk) in SentinelOS instead."); exit 2 }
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

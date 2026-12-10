/**
 * One-click fixes (Diagnose -> Fix -> Verify), Microsoft Defender actions, agent repair,
 * Active Directory account actions and update removal.
 *
 * Fixes print one JSON object: { result, summary, checks: [{ name, before, after, ok }] } where
 * result is "fixed", "not_fixed", "no_problem" or "done". The console shows whether the fix worked
 * from the checks run after it, not from the fix finishing without an error.
 *
 * Same rules as command-templates-more.ts: no PowerShell backticks or "${", Write-Error continues,
 * background scripts end with an explicit exit.
 */
import type { TemplateSeed } from "./command-templates";

/** Shared helper: prints the verification result as JSON. */
const RESULT = String.raw`function Out-Result([string]$Result, [string]$Summary, $Checks) {
  [pscustomobject]@{ result = $Result; summary = $Summary; checks = @($Checks) } | ConvertTo-Json -Depth 5 -Compress
}`;

/** Does a name lookup and a plain HTTPS request work? */
const NET_CHECKS = String.raw`function Test-Dns { try { [void](Resolve-DnsName -Name 'www.microsoft.com' -DnsOnly -ErrorAction Stop -QuickTimeout); return $true } catch { return $false } }
function Test-Web { try { $r = Invoke-WebRequest -Uri 'http://www.msftconnecttest.com/connecttest.txt' -UseBasicParsing -TimeoutSec 10 -ErrorAction Stop; return ($r.Content -match 'Microsoft Connect Test') } catch { return $false } }
function Test-Gateway { $gw = @(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1); if (-not $gw) { return $false }; return [bool](Test-Connection -ComputerName $gw[0].NextHop -Count 2 -Quiet -ErrorAction SilentlyContinue) }`;

const AD_IMPORT = String.raw`try { Import-Module ActiveDirectory -ErrorAction Stop } catch { Write-Error -ErrorAction Continue -Message 'The Active Directory PowerShell module is not installed on this PC. Run this on a domain controller, or install RSAT: Active Directory tools.'; exit 2 }`;

const USERNAME = { name: "Username", type: "string" as const, pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", required: true, description: "Sign-in name (sAMAccountName)" };

const defenderScan = (type: "QuickScan" | "FullScan") => String.raw`$ErrorActionPreference = 'Stop'
${RESULT}
try {
  $start = Get-Date
  $before = @(Get-MpThreatDetection -ErrorAction SilentlyContinue).Count
  Start-MpScan -ScanType ${type}
  $new = @(Get-MpThreatDetection -ErrorAction SilentlyContinue | Where-Object { $_.InitialDetectionTime -ge $start })
  $names = @{}
  foreach ($t in @(Get-MpThreat -ErrorAction SilentlyContinue)) { $names[[string]$t.ThreatID] = [string]$t.ThreatName }
  $found = @($new | ForEach-Object { [string]$names[[string]$_.ThreatID] + ' (' + [string](@($_.Resources) | Select-Object -First 1) + ')' })
  $checks = @([pscustomobject]@{ name = 'Threats found by this scan'; before = [string]$before + ' detections in history'; after = [string]$new.Count; ok = ($new.Count -eq 0) })
  if ($new.Count -eq 0) { Out-Result 'no_problem' 'The scan finished and found nothing.' $checks }
  else { Out-Result 'done' ('Found ' + $new.Count + ': ' + ($found -join '; ') + '. Defender has acted on them; see the Security tab.') $checks }
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('The scan failed: ' + $_.Exception.Message); exit 1 }`;

export const FIX_TEMPLATES: TemplateSeed[] = [
  /* ---------- Diagnose -> Fix -> Verify ---------- */
  {
    key: "fix-dns",
    name: "Fix: websites won't load by name (DNS)",
    description: "Checks that names resolve. Clears the DNS cache and re-registers the PC in DNS, then checks again.",
    script: String.raw`$ErrorActionPreference = 'Continue'
${RESULT}
${NET_CHECKS}
$before = Test-Dns
Clear-DnsClientCache
& ipconfig.exe /registerdns | Out-Null
Start-Sleep -Seconds 3
$after = Test-Dns
$checks = @([pscustomobject]@{ name = 'Names resolve (www.microsoft.com)'; before = $before; after = $after; ok = $after })
if ($before -and $after) { Out-Result 'no_problem' 'Name lookups were already working. The DNS cache was cleared anyway.' $checks }
elseif ($after) { Out-Result 'fixed' 'Name lookups work again.' $checks }
else { Out-Result 'not_fixed' 'Name lookups still fail. Check the DNS servers in the network settings, or the router.' $checks }
exit 0`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 120,
    requiresConfirmation: true,
  },
  {
    key: "fix-network",
    name: "Fix: no internet connection",
    description: "Checks the network adapter, router, name lookups and internet access. If something fails, renews the IP address and clears the DNS cache, then checks again. Never disconnects a working connection.",
    script: String.raw`$ErrorActionPreference = 'Continue'
${RESULT}
${NET_CHECKS}
function Get-State { [pscustomobject]@{ adapter = (@(Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object Status -eq 'Up').Count -gt 0); gateway = (Test-Gateway); dns = (Test-Dns); web = (Test-Web) } }
$b = Get-State
if ($b.adapter -and $b.gateway -and $b.dns -and $b.web) {
  Out-Result 'no_problem' 'The connection is working: adapter, router, name lookups and internet all passed.' @(
    [pscustomobject]@{ name = 'Network adapter connected'; before = $true; after = $true; ok = $true },
    [pscustomobject]@{ name = 'Router answers'; before = $true; after = $true; ok = $true },
    [pscustomobject]@{ name = 'Names resolve'; before = $true; after = $true; ok = $true },
    [pscustomobject]@{ name = 'Internet reachable'; before = $true; after = $true; ok = $true })
  exit 0
}
Clear-DnsClientCache
& ipconfig.exe /renew | Out-Null
Start-Sleep -Seconds 8
$a = Get-State
$checks = @(
  [pscustomobject]@{ name = 'Network adapter connected'; before = $b.adapter; after = $a.adapter; ok = $a.adapter },
  [pscustomobject]@{ name = 'Router answers'; before = $b.gateway; after = $a.gateway; ok = $a.gateway },
  [pscustomobject]@{ name = 'Names resolve'; before = $b.dns; after = $a.dns; ok = $a.dns },
  [pscustomobject]@{ name = 'Internet reachable'; before = $b.web; after = $a.web; ok = $a.web })
if ($a.adapter -and $a.gateway -and $a.dns -and $a.web) { Out-Result 'fixed' 'The connection works again after renewing the IP address.' $checks }
elseif (-not $a.adapter) { Out-Result 'not_fixed' 'No network adapter is connected. Check the cable or Wi-Fi.' $checks }
elseif (-not $a.gateway) { Out-Result 'not_fixed' 'The router does not answer. Check the router or the Wi-Fi signal.' $checks }
else { Out-Result 'not_fixed' 'The local network works but the internet does not. The problem is likely past this PC (router, firewall or provider).' $checks }
exit 0`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 180,
    requiresConfirmation: true,
  },
  {
    key: "fix-printing",
    name: "Fix: printing is stuck",
    description: "Stops the Print Spooler, clears stuck print jobs, starts it again, then checks it's running with an empty queue. Anything waiting to print is cancelled.",
    script: String.raw`$ErrorActionPreference = 'Continue'
${RESULT}
$spool = Join-Path $env:SystemRoot 'System32\spool\PRINTERS'
$bRun = ((Get-Service Spooler).Status -eq 'Running')
$bJobs = @(Get-ChildItem $spool -File -ErrorAction SilentlyContinue).Count
Stop-Service Spooler -Force
Start-Sleep -Seconds 2
Get-ChildItem $spool -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
Set-Service Spooler -StartupType Automatic
Start-Service Spooler
Start-Sleep -Seconds 2
$aRun = ((Get-Service Spooler).Status -eq 'Running')
$aJobs = @(Get-ChildItem $spool -File -ErrorAction SilentlyContinue).Count
$checks = @(
  [pscustomobject]@{ name = 'Print Spooler running'; before = $bRun; after = $aRun; ok = $aRun },
  [pscustomobject]@{ name = 'Stuck print jobs'; before = $bJobs; after = $aJobs; ok = ($aJobs -eq 0) })
if ($aRun -and $aJobs -eq 0) { if ($bRun -and $bJobs -eq 0) { Out-Result 'no_problem' 'The spooler was running with no stuck jobs. It was restarted anyway.' $checks } else { Out-Result 'fixed' 'The spooler is running and the queue is clear. Try printing again.' $checks } }
else { Out-Result 'not_fixed' 'The spooler still is not running cleanly. Check the printer driver, and the System event log for Print Spooler errors.' $checks }
exit 0`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 120,
    requiresConfirmation: true,
  },
  {
    key: "fix-windows-update",
    name: "Fix: Windows Update is stuck",
    description: "Stops the update services, clears the update download cache, starts them again, then checks Windows Update answers. Downloads restart from scratch.",
    script: String.raw`$ErrorActionPreference = 'Continue'
${RESULT}
function Test-WU { try { [void](New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher().GetTotalHistoryCount(); return $true } catch { return $false } }
$b = Test-WU
foreach ($s in 'wuauserv', 'bits', 'dosvc') { Stop-Service $s -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 3
Remove-Item (Join-Path $env:SystemRoot 'SoftwareDistribution\Download\*') -Recurse -Force -ErrorAction SilentlyContinue
foreach ($s in 'bits', 'wuauserv', 'dosvc') { Start-Service $s -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 5
$a = Test-WU
$svc = ((Get-Service wuauserv).Status -eq 'Running') -or ((Get-Service wuauserv).StartType -eq 'Manual')
$checks = @(
  [pscustomobject]@{ name = 'Windows Update answers'; before = $b; after = $a; ok = $a },
  [pscustomobject]@{ name = 'Update service can start'; before = $null; after = $svc; ok = $svc })
if ($a) { if ($b) { Out-Result 'done' 'Windows Update was answering; its download cache was cleared. Check for updates again.' $checks } else { Out-Result 'fixed' 'Windows Update answers again. Check for updates again.' $checks } }
else { Out-Result 'not_fixed' 'Windows Update still does not answer. Run Repair Windows system files next.' $checks }
exit 0`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 900,
    requiresConfirmation: true,
  },
  {
    key: "repair-system-files",
    name: "Repair Windows system files (DISM and SFC)",
    description: "Repairs the Windows component store (DISM), then checks and repairs system files (SFC). Takes 15 to 60 minutes. The PC stays usable.",
    script: String.raw`$ErrorActionPreference = 'Continue'
${RESULT}
$dism = & dism.exe /Online /Cleanup-Image /RestoreHealth /NoRestart 2>&1 | Out-String
$dismOk = ($LASTEXITCODE -eq 0)
$log = Join-Path $env:TEMP ('sfc-' + [guid]::NewGuid().ToString() + '.txt')
& cmd.exe /c ('sfc.exe /scannow > "' + $log + '"') | Out-Null
$sfc = (Get-Content $log -Encoding Unicode -ErrorAction SilentlyContinue | Out-String) -replace '\x00', ''
Remove-Item $log -Force -ErrorAction SilentlyContinue
$clean = $sfc -match 'did not find any integrity violations'
$repaired = $sfc -match 'found corrupt files and successfully repaired'
$failed = $sfc -match 'unable to fix'
$checks = @(
  [pscustomobject]@{ name = 'Component store repair (DISM)'; before = $null; after = $dismOk; ok = $dismOk },
  [pscustomobject]@{ name = 'System files intact (SFC)'; before = $null; after = $(if ($clean -or $repaired) { $true } elseif ($failed) { $false } else { $null }); ok = ($clean -or $repaired) })
if ($repaired) { Out-Result 'fixed' 'SFC found damaged system files and repaired them. Restart the PC to finish.' $checks }
elseif ($clean -and $dismOk) { Out-Result 'no_problem' 'No damaged system files were found.' $checks }
elseif ($failed) { Out-Result 'not_fixed' 'SFC found damaged files it could not repair. See C:\Windows\Logs\CBS\CBS.log. An in-place Windows repair install may be needed.' $checks }
else { Out-Result 'not_fixed' ('The repair did not finish normally. ' + ($dism.Trim().Split([char]10) | Select-Object -Last 1)) $checks }
exit 0`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 7200,
    requiresConfirmation: true,
  },
  {
    key: "fix-clock",
    name: "Fix: the clock is wrong",
    description: "Checks the clock against time.windows.com, starts the time service and syncs, then checks again. A wrong clock breaks sign-in and websites.",
    script: String.raw`$ErrorActionPreference = 'Continue'
${RESULT}
function Get-Offset { $o = & w32tm.exe /stripchart /computer:time.windows.com /samples:1 /dataonly 2>&1 | Out-String; $m = [regex]::Match($o, '([+-]\d+\.\d+)s'); if ($m.Success) { return [math]::Abs([double]$m.Groups[1].Value) } return $null }
$b = Get-Offset
Set-Service w32time -StartupType Automatic -ErrorAction SilentlyContinue
Start-Service w32time -ErrorAction SilentlyContinue
& w32tm.exe /config /manualpeerlist:time.windows.com /syncfromflags:manual /update | Out-Null
& w32tm.exe /resync /force | Out-Null
Start-Sleep -Seconds 3
$a = Get-Offset
$ok = ($null -ne $a -and $a -lt 5)
$checks = @([pscustomobject]@{ name = 'Seconds off from time.windows.com'; before = $(if ($null -ne $b) { [math]::Round($b, 1) } else { 'unknown' }); after = $(if ($null -ne $a) { [math]::Round($a, 1) } else { 'unknown' }); ok = $ok })
if ($ok -and $null -ne $b -and $b -lt 5) { Out-Result 'no_problem' 'The clock was already correct.' $checks }
elseif ($ok) { Out-Result 'fixed' 'The clock is correct now.' $checks }
else { Out-Result 'not_fixed' 'The clock could not be synced. Check that UDP port 123 is not blocked.' $checks }
exit 0`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 120,
    requiresConfirmation: true,
  },
  {
    key: "diagnose-disk-space",
    name: "Find what's using disk space",
    description: "Measures the biggest folders on the system drive (user profiles, Windows update cache, temp folders, Recycle Bin) and lists large files. Changes nothing.",
    script: String.raw`$ErrorActionPreference = 'Continue'
function Get-Size([string]$Path) { try { return [math]::Round(((Get-ChildItem -LiteralPath $Path -Recurse -Force -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum) / 1GB, 2) } catch { return 0 } }
$drive = $env:SystemDrive
$disk = Get-CimInstance Win32_LogicalDisk -Filter ("DeviceID='" + $drive + "'")
$folders = @()
foreach ($u in @(Get-ChildItem (Join-Path $drive 'Users') -Directory -Force -ErrorAction SilentlyContinue)) { $folders += [pscustomobject]@{ path = $u.FullName; gb = (Get-Size $u.FullName) } }
foreach ($p in @((Join-Path $env:SystemRoot 'SoftwareDistribution\Download'), (Join-Path $env:SystemRoot 'Temp'), (Join-Path $drive '$Recycle.Bin'), (Join-Path $env:SystemRoot 'Installer'), (Join-Path $drive 'Windows.old'))) { if (Test-Path -LiteralPath $p) { $folders += [pscustomobject]@{ path = $p; gb = (Get-Size $p) } } }
$big = @(Get-ChildItem (Join-Path $drive 'Users') -Recurse -Force -File -ErrorAction SilentlyContinue | Where-Object { $_.Length -gt 500MB } | Sort-Object Length -Descending | Select-Object -First 15 | ForEach-Object { [pscustomobject]@{ path = $_.FullName; gb = [math]::Round($_.Length / 1GB, 2) } })
[pscustomobject]@{ result = 'done'; summary = ('{0} GB free of {1} GB.' -f [math]::Round($disk.FreeSpace / 1GB, 1), [math]::Round($disk.Size / 1GB, 1)); folders = @($folders | Sort-Object gb -Descending); largeFiles = @($big); checks = @() } | ConvertTo-Json -Depth 4 -Compress
exit 0`,
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 1800,
    requiresConfirmation: false,
  },
  {
    key: "summarise-event-errors",
    name: "Summarise recent errors (event logs)",
    description: "Groups the last 24 hours of errors in the System and Application logs by source, with an example message for each. Changes nothing.",
    script: String.raw`$ErrorActionPreference = 'Continue'
$since = (Get-Date).AddHours(-24)
$ev = @(Get-WinEvent -FilterHashtable @{ LogName = 'System', 'Application'; Level = 1, 2; StartTime = $since } -MaxEvents 2000 -ErrorAction SilentlyContinue)
$groups = @($ev | Group-Object { $_.LogName + '|' + $_.ProviderName + '|' + $_.Id } | Sort-Object Count -Descending | Select-Object -First 20 | ForEach-Object {
  $e = $_.Group[0]
  $msg = ([string]$e.Message -split '\r?\n')[0]
  if ($msg.Length -gt 300) { $msg = $msg.Substring(0, 300) }
  [pscustomobject]@{ log = $e.LogName; source = $e.ProviderName; eventId = $e.Id; count = $_.Count; last = $_.Group[0].TimeCreated.ToUniversalTime().ToString('o'); example = $msg }
})
[pscustomobject]@{ result = 'done'; summary = ([string]$ev.Count + ' errors in the last 24 hours from ' + [string]$groups.Count + ' sources.'); groups = @($groups); checks = @() } | ConvertTo-Json -Depth 4 -Compress
exit 0`,
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 120,
    requiresConfirmation: false,
  },

  /* ---------- Microsoft Defender ---------- */
  {
    key: "defender-quick-scan",
    name: "Microsoft Defender quick scan",
    description: "Runs a Defender quick scan (usually 5 to 15 minutes) and reports anything new it finds. Defender quarantines threats as usual.",
    script: defenderScan("QuickScan"),
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 3600,
    requiresConfirmation: true,
  },
  {
    key: "defender-full-scan",
    name: "Microsoft Defender full scan",
    description: "Scans every file (can take hours and slows the PC). Reports anything new it finds.",
    script: defenderScan("FullScan"),
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 21600,
    requiresConfirmation: true,
  },
  {
    key: "defender-update",
    name: "Update Microsoft Defender definitions",
    description: "Downloads the latest Defender definitions, then checks how old they are.",
    script: String.raw`$ErrorActionPreference = 'Continue'
${RESULT}
$b = (Get-MpComputerStatus).AntivirusSignatureAge
try { Update-MpSignature -ErrorAction Stop } catch { Write-Error -ErrorAction Continue -Message ('Update failed: ' + $_.Exception.Message) }
$a = (Get-MpComputerStatus).AntivirusSignatureAge
$ok = ($a -le 1)
$checks = @([pscustomobject]@{ name = 'Definitions age (days)'; before = $b; after = $a; ok = $ok })
if ($ok -and $b -le 1) { Out-Result 'no_problem' 'Definitions were already up to date.' $checks } elseif ($ok) { Out-Result 'fixed' 'Definitions are up to date.' $checks } else { Out-Result 'not_fixed' 'Definitions are still out of date. Check that the PC can reach Windows Update.' $checks }
exit 0`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 600,
    requiresConfirmation: true,
  },

  /* ---------- Agent ---------- */
  {
    key: "repair-agent",
    name: "Repair the SentinelOS agent",
    description: "Re-creates the agent's scheduled tasks (agent and watchdog), clears leftover command folders, and checks both tasks are in place.",
    script: String.raw`$ErrorActionPreference = 'Continue'
${RESULT}
$root = Join-Path $env:ProgramData 'SentinelOS\Agent'
$tasks = 'SentinelOS Agent', 'SentinelOS Agent Watchdog'
$b = @($tasks | ForEach-Object { [bool](Get-ScheduledTask -TaskName $_ -ErrorAction SilentlyContinue) })
& (Join-Path $PSHOME 'powershell.exe') -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $root 'agent.ps1') -RegisterTasks
Get-ChildItem (Join-Path $root 'jobs') -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'bg' -and $_.LastWriteTime -lt (Get-Date).AddDays(-1) } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
$a = @($tasks | ForEach-Object { $t = Get-ScheduledTask -TaskName $_ -ErrorAction SilentlyContinue; [bool]($t -and $t.State -ne 'Disabled') })
$checks = @(
  [pscustomobject]@{ name = 'Agent task in place'; before = $b[0]; after = $a[0]; ok = $a[0] },
  [pscustomobject]@{ name = 'Watchdog task in place'; before = $b[1]; after = $a[1]; ok = $a[1] })
if ($a[0] -and $a[1]) { if ($b[0] -and $b[1]) { Out-Result 'done' 'Both tasks were in place and have been re-created.' $checks } else { Out-Result 'fixed' 'The agent tasks are back in place.' $checks } } else { Out-Result 'not_fixed' 'The tasks could not be created. Reinstall the agent with Add device.' $checks }
exit 0`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 120,
    requiresConfirmation: true,
  },

  /* ---------- Windows updates: undo ---------- */
  {
    key: "uninstall-windows-update",
    name: "Remove a Windows update",
    description: "Uninstalls one update by its KB number (for example one that broke an app). Some updates, such as most cumulative updates combined with servicing stack updates, can't be removed this way.",
    script: String.raw`param([Parameter(Mandatory)][string]$KB)
$ErrorActionPreference = 'Continue'
${RESULT}
$num = $KB -replace '^KB', ''
$b = [bool](Get-HotFix -Id ('KB' + $num) -ErrorAction SilentlyContinue)
if (-not $b) { Out-Result 'no_problem' ('KB' + $num + ' is not installed on this PC.') @([pscustomobject]@{ name = ('KB' + $num + ' installed'); before = $false; after = $false; ok = $true }); exit 0 }
$p = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\wusa.exe') -ArgumentList @('/uninstall', ('/kb:' + $num), '/quiet', '/norestart') -Wait -PassThru
$a = [bool](Get-HotFix -Id ('KB' + $num) -ErrorAction SilentlyContinue)
$restart = ($p.ExitCode -eq 3010)
$checks = @([pscustomobject]@{ name = ('KB' + $num + ' installed'); before = $b; after = $(if ($restart) { 'removed after restart' } else { $a }); ok = ((-not $a) -or $restart) })
if ($restart) { Out-Result 'fixed' ('KB' + $num + ' will be removed when the PC restarts.') $checks }
elseif (-not $a) { Out-Result 'fixed' ('KB' + $num + ' was removed.') $checks }
else { Out-Result 'not_fixed' ('Windows could not remove KB' + $num + ' (code ' + $p.ExitCode + '). Some updates are permanent.') $checks }
exit 0`,
    parameters: [{ name: "KB", type: "string", pattern: "^(KB)?[0-9]{6,8}$", required: true, description: "Update to remove (KB number)" }],
    risk: "DESTRUCTIVE",
    timeoutSec: 3600,
    requiresConfirmation: true,
  },

  /* ---------- Active Directory ---------- */
  {
    key: "ad-check-account",
    name: "Check a domain account (why can't they sign in?)",
    description: "Reads a user's Active Directory account: enabled, locked out, expired, password expired or must change, failed attempts, last sign-in, and which computer caused a lockout. Changes nothing. Run it on a domain controller or a PC with RSAT.",
    script: String.raw`param([Parameter(Mandatory)][string]$Username)
$ErrorActionPreference = 'Stop'
${AD_IMPORT}
try {
  $u = Get-ADUser -Identity $Username -Properties Enabled, LockedOut, AccountExpirationDate, PasswordExpired, PasswordLastSet, PasswordNeverExpires, LastBadPasswordAttempt, BadLogonCount, LastLogonDate, AccountLockoutTime, DisplayName, mail, Department, Title, 'msDS-UserPasswordExpiryTimeComputed', pwdLastSet, MemberOf, DistinguishedName
  $expiry = $null
  $raw = $u.'msDS-UserPasswordExpiryTimeComputed'
  if ($raw -and $raw -gt 0 -and $raw -lt 9223372036854775807) { $expiry = [datetime]::FromFileTimeUtc($raw).ToString('o') }
  $source = $null
  if ($u.LockedOut) {
    try {
      $pdc = (Get-ADDomain).PDCEmulator
      $e = Get-WinEvent -ComputerName $pdc -FilterHashtable @{ LogName = 'Security'; Id = 4740 } -MaxEvents 200 -ErrorAction Stop | Where-Object { $_.Properties[0].Value -eq $u.SamAccountName } | Select-Object -First 1
      if ($e) { $source = [string]$e.Properties[1].Value }
    } catch { $source = $null }
  }
  [pscustomobject]@{
    found = $true; username = $u.SamAccountName; displayName = [string]$u.DisplayName; email = [string]$u.mail; department = [string]$u.Department; title = [string]$u.Title
    enabled = [bool]$u.Enabled; lockedOut = [bool]$u.LockedOut; lockoutTime = $(if ($u.AccountLockoutTime) { $u.AccountLockoutTime.ToUniversalTime().ToString('o') } else { $null }); lockoutSource = $source
    accountExpires = $(if ($u.AccountExpirationDate) { $u.AccountExpirationDate.ToUniversalTime().ToString('o') } else { $null })
    passwordExpired = [bool]$u.PasswordExpired; mustChangePassword = ($u.pwdLastSet -eq 0); passwordNeverExpires = [bool]$u.PasswordNeverExpires
    passwordLastSet = $(if ($u.PasswordLastSet) { $u.PasswordLastSet.ToUniversalTime().ToString('o') } else { $null }); passwordExpires = $expiry
    badLogonCount = [int]$u.BadLogonCount; lastBadPassword = $(if ($u.LastBadPasswordAttempt) { $u.LastBadPasswordAttempt.ToUniversalTime().ToString('o') } else { $null })
    lastLogon = $(if ($u.LastLogonDate) { $u.LastLogonDate.ToUniversalTime().ToString('o') } else { $null })
    groups = @($u.MemberOf | Select-Object -First 50 | ForEach-Object { ($_ -split ',')[0] -replace '^CN=', '' })
    ou = (($u.DistinguishedName -split ',', 2)[1])
  } | ConvertTo-Json -Depth 4 -Compress
  exit 0
} catch [Microsoft.ActiveDirectory.Management.ADIdentityNotFoundException] {
  [pscustomobject]@{ found = $false; username = $Username } | ConvertTo-Json -Compress
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Could not read the account: ' + $_.Exception.Message); exit 1 }`,
    parameters: [USERNAME],
    risk: "READ_ONLY",
    timeoutSec: 120,
    requiresConfirmation: false,
  },
  {
    key: "ad-unlock-account",
    name: "Unlock a domain account",
    description: "Unlocks a locked-out Active Directory account, then checks it's unlocked. Needs a domain controller, or a PC whose computer account may unlock users.",
    script: String.raw`param([Parameter(Mandatory)][string]$Username)
$ErrorActionPreference = 'Stop'
${AD_IMPORT}
${RESULT}
try {
  $b = (Get-ADUser -Identity $Username -Properties LockedOut).LockedOut
  Unlock-ADAccount -Identity $Username
  $a = (Get-ADUser -Identity $Username -Properties LockedOut).LockedOut
  $checks = @([pscustomobject]@{ name = 'Account locked out'; before = [bool]$b; after = [bool]$a; ok = (-not $a) })
  if (-not $b) { Out-Result 'no_problem' 'The account was not locked out.' $checks } elseif (-not $a) { Out-Result 'fixed' 'The account is unlocked. If it locks again, check the lockout source for a device with an old password.' $checks } else { Out-Result 'not_fixed' 'The account is still locked out.' $checks }
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Could not unlock: ' + $_.Exception.Message); exit 1 }`,
    parameters: [USERNAME],
    risk: "DISRUPTIVE",
    timeoutSec: 60,
    requiresConfirmation: true,
  },
  {
    key: "ad-enable-account",
    name: "Enable a domain account",
    description: "Enables a disabled Active Directory account, then checks it's enabled.",
    script: String.raw`param([Parameter(Mandatory)][string]$Username)
$ErrorActionPreference = 'Stop'
${AD_IMPORT}
${RESULT}
try {
  $b = (Get-ADUser -Identity $Username).Enabled
  Enable-ADAccount -Identity $Username
  $a = (Get-ADUser -Identity $Username).Enabled
  Out-Result $(if ($b) { 'no_problem' } elseif ($a) { 'fixed' } else { 'not_fixed' }) $(if ($a) { 'The account is enabled.' } else { 'The account is still disabled.' }) @([pscustomobject]@{ name = 'Account enabled'; before = [bool]$b; after = [bool]$a; ok = [bool]$a })
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Could not enable: ' + $_.Exception.Message); exit 1 }`,
    parameters: [USERNAME],
    risk: "DISRUPTIVE",
    timeoutSec: 60,
    requiresConfirmation: true,
  },
  {
    key: "ad-disable-account",
    name: "Disable a domain account",
    description: "Disables an Active Directory account (for example when someone leaves), then checks it's disabled. They can't sign in anywhere on the domain afterwards.",
    script: String.raw`param([Parameter(Mandatory)][string]$Username)
$ErrorActionPreference = 'Stop'
${AD_IMPORT}
${RESULT}
try {
  $b = (Get-ADUser -Identity $Username).Enabled
  Disable-ADAccount -Identity $Username
  $a = (Get-ADUser -Identity $Username).Enabled
  Out-Result $(if (-not $b) { 'no_problem' } elseif (-not $a) { 'done' } else { 'not_fixed' }) $(if (-not $a) { 'The account is disabled.' } else { 'The account is still enabled.' }) @([pscustomobject]@{ name = 'Account enabled'; before = [bool]$b; after = [bool]$a; ok = (-not $a) })
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Could not disable: ' + $_.Exception.Message); exit 1 }`,
    parameters: [USERNAME],
    risk: "DESTRUCTIVE",
    timeoutSec: 60,
    requiresConfirmation: true,
  },
  {
    key: "ad-require-password-change",
    name: "Make a domain user change their password",
    description: "Makes the user choose a new password at their next sign-in. Doesn't set or reveal any password.",
    script: String.raw`param([Parameter(Mandatory)][string]$Username)
$ErrorActionPreference = 'Stop'
${AD_IMPORT}
${RESULT}
try {
  Set-ADUser -Identity $Username -ChangePasswordAtLogon $true
  $a = ((Get-ADUser -Identity $Username -Properties pwdLastSet).pwdLastSet -eq 0)
  Out-Result $(if ($a) { 'done' } else { 'not_fixed' }) $(if ($a) { 'They will be asked for a new password at their next sign-in.' } else { 'The setting did not apply (check that the password is not set to never expire).' }) @([pscustomobject]@{ name = 'Must change password at next sign-in'; before = $null; after = $a; ok = $a })
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Could not set it: ' + $_.Exception.Message); exit 1 }`,
    parameters: [USERNAME],
    risk: "DISRUPTIVE",
    timeoutSec: 60,
    requiresConfirmation: true,
  },
];

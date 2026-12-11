<#
  SentinelOS Agent installer.
  Normally run through the command shown in SentinelOS > Add device, in PowerShell as administrator.
#>
param(
  [Parameter(Mandatory = $true)][string[]]$Servers,
  [Parameter(Mandatory = $true)][string]$Token,
  [string]$Fingerprint = ''
)

$ErrorActionPreference = 'Stop'
$Root = Join-Path $env:ProgramData 'SentinelOS\Agent'
$TaskName = 'SentinelOS Agent'

function Say([string]$Text, [string]$Color = 'Gray') { Write-Host $Text -ForegroundColor $Color }

# Runs a script as SYSTEM through a short-lived scheduled task and returns its exit code.
# Needed when agent protection is on: then only SYSTEM can change the agent's files and tasks.
function Invoke-AsSystem([string]$Script) {
  $name = 'SentinelOS Agent Setup'
  $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($Script))
  $action = New-ScheduledTaskAction -Execute "$PSHOME\powershell.exe" -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -EncodedCommand $enc"
  $principal = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
  Register-ScheduledTask -TaskName $name -Action $action -Principal $principal -Force | Out-Null
  try {
    Start-ScheduledTask -TaskName $name
    $deadline = (Get-Date).AddSeconds(120)
    do { Start-Sleep -Milliseconds 500; $code = (Get-ScheduledTaskInfo -TaskName $name).LastTaskResult } while (($code -eq 267011 -or $code -eq 267009) -and (Get-Date) -lt $deadline)
    return $code
  } finally { Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue }
}

function Test-Writable([string]$Folder) {
  if (-not (Test-Path $Folder)) { return $true }
  $probe = Join-Path $Folder ".write-test-$PID"
  try { Set-Content -Path $probe -Value 'x' -ErrorAction Stop; Remove-Item $probe -Force; return $true } catch { return $false }
}

try {
  $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Say 'Please run PowerShell as administrator (right-click Start > Terminal (Admin)) and paste the command again.' 'Red'
    return
  }
  if ([Environment]::OSVersion.Version.Major -lt 10) { Say 'SentinelOS needs Windows 10, Windows 11 or Windows Server 2016 or later.' 'Red'; return }
  if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { Say 'PowerShell is restricted on this computer (Constrained Language Mode), so the agent cannot run. Ask your administrator to allow it.' 'Red'; return }

  Say 'Installing the SentinelOS agent...' 'Cyan'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  if ($Fingerprint) {
    [Net.ServicePointManager]::ServerCertificateValidationCallback = [scriptblock]::Create(
      "param(`$s,`$c,`$ch,`$e) ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash(`$c.GetRawCertData())) -replace '-') -eq '$Fingerprint'")
  }

  # The agent is protected on this PC: only reinstall with a valid install command from SentinelOS.
  if (-not (Test-Writable $Root)) {
    $ok = $false
    foreach ($s in $Servers) {
      try {
        $c = New-Object Net.WebClient; $c.Headers['Content-Type'] = 'application/json'
        $reply = $c.UploadString("$s/api/agent/enroll-check", (@{ token = $Token } | ConvertTo-Json -Compress))
        $ok = ($reply | ConvertFrom-Json).valid -eq $true
        break
      } catch { }
    }
    if (-not $ok) { throw 'The agent on this PC is protected, and this install command is not valid. Copy a new one from SentinelOS (Add device).' }
    Say 'Unlocking the protected agent for the reinstall...' 'Cyan'
    $unlock = @'
$r = Join-Path $env:ProgramData 'SentinelOS\Agent'
& icacls.exe (Split-Path $r) /reset /C /Q | Out-Null
& icacls.exe $r /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' /C /Q | Out-Null
$svc = New-Object -ComObject Schedule.Service; $svc.Connect()
foreach ($n in 'SentinelOS Agent', 'SentinelOS Agent Watchdog') { try { $svc.GetFolder('\').GetTask($n).SetSecurityDescriptor('D:(A;;FA;;;SY)(A;;FA;;;BA)', 0) } catch { } }
Set-Content -Path (Join-Path $r 'unlocked-by-install.txt') -Value 'reinstall'
exit 0
'@
    if ((Invoke-AsSystem $unlock) -ne 0 -or -not (Test-Writable $Root)) { throw 'Could not unlock the protected agent for the reinstall.' }
  }

  # Folder readable only by SYSTEM and Administrators (well-known SIDs work in every language).
  New-Item -ItemType Directory -Path $Root -Force | Out-Null
  & icacls.exe $Root /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null

  $client = New-Object Net.WebClient
  $server = $null
  foreach ($s in $Servers) {
    try { $agentCode = $client.DownloadString("$s/agent/agent.ps1"); $uninstallCode = $client.DownloadString("$s/agent/uninstall.ps1"); $server = $s; break } catch { Say "  $s is not reachable, trying the next address..." 'DarkGray' }
  }
  if (-not $server) { throw 'Could not reach SentinelOS. Make sure it is open on the other computer and both computers are on the same network.' }
  [void][scriptblock]::Create($agentCode)
  Set-Content -Path (Join-Path $Root 'agent.ps1') -Value $agentCode -Encoding UTF8
  Set-Content -Path (Join-Path $Root 'uninstall.ps1') -Value $uninstallCode -Encoding UTF8

  # Keep the same identity when reinstalling, so the device keeps its history.
  $configFile = Join-Path $Root 'config.json'
  $agentId = [guid]::NewGuid().ToString()
  if (Test-Path $configFile) { try { $old = Get-Content $configFile -Raw | ConvertFrom-Json; if ($old.agentId) { $agentId = [string]$old.agentId } } catch { } }
  $ordered = @($server) + @($Servers | Where-Object { $_ -ne $server })
  @{ servers = $ordered; fingerprint = $Fingerprint; agentId = $agentId } | ConvertTo-Json | Set-Content -Path $configFile -Encoding UTF8

  Say 'Connecting this computer to SentinelOS...' 'Cyan'
  # Run in a child PowerShell with the policy bypassed for this run only: Windows blocks .ps1 files by default.
  & "$PSHOME\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $Root 'agent.ps1') -Enroll -Token $Token
  if ($LASTEXITCODE -ne 0) {
    $tail = Get-Content (Join-Path $Root 'agent.log') -Tail 3 -ErrorAction SilentlyContinue
    throw "Enrollment failed. $($tail -join ' ')"
  }

  # Scheduled tasks: the agent (every minute and at start-up, as SYSTEM, also on battery, never two
  # at once) and its watchdog (every 30 minutes). Registered by the agent itself so there's one definition.
  & "$PSHOME\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $Root 'agent.ps1') -RegisterTasks
  if ($LASTEXITCODE -ne 0) { throw 'Could not create the scheduled tasks. See agent.log in the agent folder.' }
  Start-ScheduledTask -TaskName $TaskName

  Say ''
  Say "Done. $env:COMPUTERNAME is now monitored by SentinelOS." 'Green'
  Say 'It will appear in the console within a minute. You can close this window.' 'Green'
  Say "Agent files: $Root   Scheduled task: $TaskName" 'DarkGray'
} catch {
  Say ''
  Say "SentinelOS agent was not installed: $($_.Exception.Message)" 'Red'
}

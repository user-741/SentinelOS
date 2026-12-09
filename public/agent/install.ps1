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

  # Scheduled task: every minute and at start-up, as SYSTEM, also on battery, never two at once.
  $action = New-ScheduledTaskAction -Execute "$PSHOME\powershell.exe" -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Root\agent.ps1`""
  $every = New-ScheduledTaskTrigger -Once -At (Get-Date).AddSeconds(30) -RepetitionInterval (New-TimeSpan -Minutes 1) -RepetitionDuration (New-TimeSpan -Days 3650)
  $boot = New-ScheduledTaskTrigger -AtStartup
  $principal = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
  Register-ScheduledTask -TaskName $TaskName -Description 'SentinelOS monitoring agent. Reports health to your SentinelOS console every minute. Remove with C:\ProgramData\SentinelOS\Agent\uninstall.ps1.' -Action $action -Trigger $every, $boot -Principal $principal -Settings $settings -Force | Out-Null
  Start-ScheduledTask -TaskName $TaskName

  Say ''
  Say "Done. $env:COMPUTERNAME is now monitored by SentinelOS." 'Green'
  Say 'It will appear in the console within a minute. You can close this window.' 'Green'
  Say "Agent files: $Root   Scheduled task: $TaskName" 'DarkGray'
} catch {
  Say ''
  Say "SentinelOS agent was not installed: $($_.Exception.Message)" 'Red'
}

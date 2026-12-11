<#
  Removes the SentinelOS agent from this computer. Run in PowerShell as administrator.
  If agent protection is on, it asks for this PC's removal code (in SentinelOS: Devices > this PC >
  Security > Agent protection), and SentinelOS is told the agent was removed.
  The device stays listed in SentinelOS until you remove it there.
#>
param([string]$Code)

$ErrorActionPreference = 'Stop'
$Root = Join-Path $env:ProgramData 'SentinelOS\Agent'
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Write-Host 'Please run this as administrator.' -ForegroundColor Red; return }

function Test-Writable([string]$Folder) {
  if (-not (Test-Path $Folder)) { return $true }
  $probe = Join-Path $Folder ".write-test-$PID"
  try { Set-Content -Path $probe -Value 'x' -ErrorAction Stop; Remove-Item $probe -Force; return $true } catch { return $false }
}

# Protected: the agent removes itself, as SYSTEM, once it has checked the removal code.
if (-not (Test-Writable $Root)) {
  if (-not $Code) { $Code = Read-Host 'The agent on this PC is protected. Enter its removal code from SentinelOS' }
  $Code = ($Code -replace '[^A-Za-z0-9-]', '')
  $by = ("$env:USERDOMAIN\$env:USERNAME" -replace '[^\w .\\-]', '')
  $name = 'SentinelOS Agent Removal'
  $action = New-ScheduledTaskAction -Execute "$PSHOME\powershell.exe" -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File ""$Root\agent.ps1"" -Uninstall -Code ""$Code"" -By ""$by"""
  $system = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
  Register-ScheduledTask -TaskName $name -Action $action -Principal $system -Force | Out-Null
  try {
    Start-ScheduledTask -TaskName $name
    $deadline = (Get-Date).AddSeconds(120)
    do { Start-Sleep -Milliseconds 500; $result = (Get-ScheduledTaskInfo -TaskName $name).LastTaskResult } while (($result -eq 267011 -or $result -eq 267009) -and (Get-Date) -lt $deadline)
  } finally { Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue }
  switch ($result) {
    0 { Write-Host 'The SentinelOS agent has been removed from this computer.' -ForegroundColor Green }
    5 { Write-Host 'That removal code is not right. SentinelOS has been told about this attempt.' -ForegroundColor Red }
    6 { Write-Host 'Too many wrong removal codes. Try again in an hour.' -ForegroundColor Red }
    default { Write-Host "The agent could not be removed (code $result). Remove the PC in SentinelOS instead." -ForegroundColor Red }
  }
  return
}

try { Unregister-ScheduledTask -TaskName 'SentinelOS Agent Watchdog' -Confirm:$false } catch { }
try { Unregister-ScheduledTask -TaskName 'SentinelOS Agent' -Confirm:$false } catch { }
# If the PC was isolated, give it its network back before the agent goes.
try {
  Get-NetFirewallRule -PolicyStore localhost -Group 'SentinelOS isolation' -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue
  if (Test-Path (Join-Path $env:ProgramData 'SentinelOS\Agent\isolation.json')) {
    Set-NetFirewallProfile -PolicyStore localhost -Profile Domain, Private, Public -Enabled NotConfigured -DefaultInboundAction NotConfigured -DefaultOutboundAction NotConfigured -AllowLocalFirewallRules NotConfigured -AllowLocalIPsecRules NotConfigured
  }
} catch { }
# The "Get IT help" shortcut and the staff portal certificate, if the agent added them.
foreach ($f in @((Join-Path $env:PUBLIC 'Desktop\Get IT help.url'), (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\Get IT help.url'))) { if (Test-Path $f) { Remove-Item $f -Force } }
try {
  $store = New-Object Security.Cryptography.X509Certificates.X509Store('Root', 'LocalMachine'); $store.Open('ReadWrite')
  foreach ($c in @($store.Certificates)) { if ($c.Subject -match 'O=SentinelOS staff portal') { $store.Remove($c) } }
  $store.Close()
} catch { }
Set-Location $env:SystemRoot
Remove-Item -Path $Root -Recurse -Force -ErrorAction SilentlyContinue
$parent = Join-Path $env:ProgramData 'SentinelOS'
if ((Test-Path $parent) -and -not (Get-ChildItem $parent -Force)) { Remove-Item $parent -Force }
Write-Host 'The SentinelOS agent has been removed from this computer.' -ForegroundColor Green

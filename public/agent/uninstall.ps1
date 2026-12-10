<#
  Removes the SentinelOS agent from this computer. Run in PowerShell as administrator.
  The device stays listed in SentinelOS until you remove it there (it will show as offline).
#>
$ErrorActionPreference = 'Stop'
$Root = Join-Path $env:ProgramData 'SentinelOS\Agent'
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Write-Host 'Please run this as administrator.' -ForegroundColor Red; return }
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

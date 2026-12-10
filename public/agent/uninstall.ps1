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
Set-Location $env:SystemRoot
Remove-Item -Path $Root -Recurse -Force -ErrorAction SilentlyContinue
$parent = Join-Path $env:ProgramData 'SentinelOS'
if ((Test-Path $parent) -and -not (Get-ChildItem $parent -Force)) { Remove-Item $parent -Force }
Write-Host 'The SentinelOS agent has been removed from this computer.' -ForegroundColor Green

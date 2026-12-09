# Starts SentinelOS for development: database (if using Docker) and the web console.
# Run from the project folder:  powershell -ExecutionPolicy Bypass -File .\start.ps1

$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

if (-not (Test-Path node_modules)) { Write-Host "Run setup.ps1 first." -ForegroundColor Red; exit 1 }

$docker = Get-Command docker -ErrorAction SilentlyContinue
if ($docker) {
  docker info *> $null
  if ($LASTEXITCODE -eq 0) { docker compose up -d db redis | Out-Null }
}

# Open the console once the server is up.
Start-Job -ScriptBlock {
  for ($i = 0; $i -lt 60; $i++) {
    try { Invoke-WebRequest -UseBasicParsing http://localhost:3000/api/health -TimeoutSec 2 | Out-Null; Start-Process "http://localhost:3000"; break } catch { Start-Sleep -Seconds 2 }
  }
} | Out-Null

Write-Host "Starting SentinelOS at http://localhost:3000 (Ctrl+C to stop)" -ForegroundColor Cyan
npm run dev

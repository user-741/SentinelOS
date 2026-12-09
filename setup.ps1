# SentinelOS one-step setup for Windows.
# Run from the project folder:  powershell -ExecutionPolicy Bypass -File .\setup.ps1
# Safe to run again: it only creates what is missing.

$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Fail($msg) { Write-Host "`n[X] $msg" -ForegroundColor Red; exit 1 }

Step "Checking Node.js"
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Fail "Node.js is not installed. Install the LTS version from https://nodejs.org, then run this again." }
$ver = (node -v).TrimStart("v").Split(".")
if ([int]$ver[0] -lt 20 -or ([int]$ver[0] -eq 20 -and [int]$ver[1] -lt 19)) { Fail "Node.js 20.19 or newer is required (found $(node -v))." }
Write-Host "Node $(node -v)"

Step "Checking PostgreSQL"
$useDocker = $false
$docker = Get-Command docker -ErrorAction SilentlyContinue
if ($docker) {
  docker info *> $null
  if ($LASTEXITCODE -eq 0) { $useDocker = $true } else { Write-Host "Docker is installed but not running. Start Docker Desktop to use it." -ForegroundColor Yellow }
}
if ($useDocker) {
  Write-Host "Starting PostgreSQL and Redis in Docker..."
  docker compose up -d db redis
  if ($LASTEXITCODE -ne 0) { Fail "docker compose failed." }
  Write-Host "Waiting for PostgreSQL to accept connections..."
  for ($i = 0; $i -lt 30; $i++) {
    docker compose exec -T db pg_isready -U sentinel -d sentinelos *> $null
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep -Seconds 2
  }
} else {
  $pg = Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue
  if (-not $pg) {
    Fail "No database found. Either install and start Docker Desktop (https://www.docker.com/products/docker-desktop), or install PostgreSQL 16 (https://www.postgresql.org/download/windows/) and create a 'sentinel' user and 'sentinelos' database, then run this again."
  }
  Write-Host "Using the PostgreSQL server already running on port 5432. Make sure DATABASE_URL in .env matches it."
}

Step "Creating .env"
if (-not (Test-Path .env)) {
  Copy-Item .env.example .env
  Write-Host "Created .env from .env.example"
} else { Write-Host ".env already exists, leaving it as is" }

Step "Installing dependencies (a few minutes the first time)"
npm install
if ($LASTEXITCODE -ne 0) { Fail "npm install failed." }

Step "Generating the database client"
npx prisma generate
if ($LASTEXITCODE -ne 0) { Fail "prisma generate failed." }

Step "Applying database migrations"
npx prisma migrate deploy
if ($LASTEXITCODE -ne 0) { Fail "Migrations failed. Check that DATABASE_URL in .env points at a running PostgreSQL." }

Step "Seeding roles, alert rules, command allowlist and the first admin"
npm run db:seed
if ($LASTEXITCODE -ne 0) { Fail "Seeding failed." }

Step "Creating the simulated demo environment"
npm run demo:seed
if ($LASTEXITCODE -ne 0) { Fail "Demo seed failed." }

Write-Host "`nSetup complete." -ForegroundColor Green
Write-Host "If a password was printed above under 'Generated password', save it now. It is only shown once."
Write-Host "Start SentinelOS any time with:  powershell -ExecutionPolicy Bypass -File .\start.ps1"

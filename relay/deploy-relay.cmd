@echo off
setlocal
cd /d "%~dp0"
echo.
echo  SentinelOS Relay
echo  ----------------
echo  This puts your own relay on Cloudflare's free plan, so your PCs can reach SentinelOS from any network.
echo  A browser window will open: sign in to Cloudflare, or create a free account (no card needed), then click Allow.
echo.
where npm >nul 2>nul || (
  echo  Node.js is needed. Install the LTS version from https://nodejs.org, then run this again.
  pause
  exit /b 1
)
call npm install --no-audit --no-fund || goto :fail
call npx wrangler login || goto :fail
call npx wrangler deploy || goto :fail
echo.
echo  Done. Copy the https://...workers.dev address shown above into SentinelOS:
echo  Settings, Device connections, Relay address, then Save.
echo.
pause
exit /b 0
:fail
echo.
echo  That didn't work. The message above says why.
pause
exit /b 1

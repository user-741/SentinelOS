# SentinelOS

Endpoint monitoring and remote IT support for Windows fleets, as a Windows desktop app, a website and an installable web app. One console to see every enrolled computer, spot the ones in trouble, dig into why, and (in later phases) fix them with approved, audited actions.

![Overview dashboard](docs/screenshots/03-overview.png)

[![Desktop app](https://github.com/user-741/SentinelOS/actions/workflows/desktop-release.yml/badge.svg)](https://github.com/user-741/SentinelOS/actions/workflows/desktop-release.yml) ![License: MIT](https://img.shields.io/badge/license-MIT-blue)

> **Status: Phase 1 of 7 complete.** The console, database, authentication, role-based access, audit trail, dashboard and device inventory are built and tested. The Windows agent is Phase 2. Until then, real devices cannot enrol, and you can explore everything with the clearly labelled **Simulated** environment. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full design and roadmap.

## Features (Phase 1)

- **Overview dashboard** built entirely from database queries: enrolled, online, offline and attention counts, critical alerts, open tickets, fleet CPU and memory with 24-hour history, storage health, OS distribution, top utilisation, recent alerts, recent admin activity and recently accessed devices. Shows when data is live, stale or offline.
- **Device inventory** with search (hostname, IP, serial, owner), filters (status, OS, group, tag), sortable columns, pagination, groups, tags, owner assignment, maintenance mode and decommissioning.
- **Device detail** tabs: overview, hardware, performance (1h / 6h / 24h / 7d), processes, installed applications, Windows services, network, security events, support history and per-device audit activity.
- **Employees** with device assignments.
- **Audit log** of every privileged action and sign-in attempt, filterable by action, actor and result.
- **Security**: bcrypt passwords, server-side sessions with idle and absolute expiry, lockout and rate limiting, RBAC (Administrator / Technician / Viewer), strict input validation, CSRF origin checks, security headers.
- **Website and app**: the console runs in any browser and installs as an app on Windows, macOS, Android and iOS from the same server. Installed, it opens in its own window with a taskbar or home-screen icon and shortcuts to Devices and Devices needing attention.
- **Demo environment**: 14 simulated Windows endpoints (Windows 10, 11, Server 2019 and 2022) with online, offline, stale, high-CPU, high-memory, low-disk and maintenance scenarios. Simulated data is flagged in the database and kept in its own view, so it is never mixed with real telemetry.

## Tech stack

Next.js 15 (App Router) · TypeScript · Progressive Web App (manifest + service worker) · Tailwind CSS · shadcn-style components (Radix) · Lucide icons · Recharts · PostgreSQL 16 · Prisma 7 · Zod · Vitest. Redis joins in Phase 2. Everything is free and open source, with no cloud dependency.

## Quick start

**Windows, one step:** install [Node.js LTS](https://nodejs.org) and [Docker Desktop](https://www.docker.com/products/docker-desktop) (or a local PostgreSQL 16), then double-click **setup.cmd** in the project folder (first time only) and **start.cmd** to run it. Or from PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1   # first time only
powershell -ExecutionPolicy Bypass -File .\start.ps1   # every time after
```

`setup.ps1` installs dependencies, creates `.env`, starts the database, applies migrations and seeds the admin account and demo data. `start.ps1` starts the database, the demo simulator and the console, then opens it in your browser.

### Manual setup

**Requirements:** Node.js 20.19 or newer (22 LTS recommended), and either Docker Desktop or a local PostgreSQL 16.

```powershell
# 1. Install dependencies
npm install

# 2. Start PostgreSQL and Redis (or point DATABASE_URL at your own Postgres)
docker compose up -d db redis

# 3. Configure
copy .env.example .env        # macOS/Linux: cp .env.example .env
#    Optionally set ADMIN_PASSWORD in .env. If you leave it empty, a strong one is generated and printed.

# 4. Create the database schema and seed roles, alert rules, command allowlist and the first admin
npx prisma generate
npm run db:migrate
npm run db:seed

# 5. (Optional) Create the demo environment and keep it reporting live
npm run demo:seed
npm run demo:simulate         # leave running in its own terminal

# 6. Start the console
npm run dev                   # http://localhost:3000
```

Sign in with `ADMIN_EMAIL` and the password from step 4. To see the demo devices, click **Simulated** in the top bar. **Production** shows only real enrolled devices, which stays empty until the Phase 2 agent exists.

### Production build

```powershell
npm run build
npm start
```

Set `COOKIE_SECURE=true` when serving over HTTPS.

## Windows desktop app

SentinelOS ships as a native Windows program. It runs its own private PostgreSQL database in the background, so there is nothing else to install: no Docker, no Node.js, no setup scripts.

1. Download **SentinelOS-Setup-x.y.z.exe** from the [Releases page](https://github.com/user-741/SentinelOS/releases).
2. Run it. The installer shows the MIT licence, lets you choose the folder, and adds Start menu and desktop shortcuts.
3. Open **SentinelOS**. The first launch creates the database (a few seconds) and shows a screen to create your administrator account.
4. To explore with sample data, use **Demo > Load Demo Environment** in the menu bar, then click **Simulated** in the top bar.

| | |
|---|---|
| Data and database | `%APPDATA%\SentinelOS\data` (kept when you uninstall) |
| Logs | `%APPDATA%\SentinelOS\logs` (File > Open Logs Folder) |
| Network | The database and console listen on `127.0.0.1` only |
| Database password | Generated on first run and stored encrypted with Windows DPAPI |

The installer is not code-signed yet, so SmartScreen may say "Windows protected your PC". Choose **More info**, then **Run anyway**.

**Building it yourself** (on Windows): `npm ci`, `npx prisma generate`, then `npm run desktop:build:win`. The installer appears in `desktop/dist`. Pushing a tag such as `v0.1.0` runs the same build on GitHub Actions, launches the app to check it starts, and publishes the installer as a GitHub Release.

## Install as a web app

SentinelOS is a progressive web app, so the same server gives you both the website and the app. No app store or extra build is needed.

- **Windows / macOS (Edge or Chrome):** open the console and click **Install app** in the top bar, or the install icon in the address bar. It gets its own window, a Start menu or Dock entry, and can be pinned to the taskbar.
- **Android (Chrome):** menu, then **Install app** / **Add to Home screen**.
- **iPhone / iPad (Safari):** Share, then **Add to Home Screen**.

Browsers only offer installation over HTTPS or on `localhost`. For other computers on your network, serve SentinelOS over HTTPS (for example behind Caddy or IIS with a certificate) and set `COOKIE_SECURE=true`.

For security, the app does not store device or audit data on the computer. Only the app shell (icons, scripts and an offline notice) is cached. If the server cannot be reached, it shows a clear offline screen instead of stale numbers.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Unit tests (plus integration tests when `TEST_BASE_URL` is set, see below) |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm run db:migrate` | Apply migrations (`prisma migrate deploy`) |
| `npm run db:seed` | Idempotent seed: roles, alert rules, command templates, first admin |
| `npm run demo:seed` | Rebuild the simulated environment (replaces previous simulated data) |
| `npm run demo:simulate` | Keep simulated devices reporting every 15 s (`--once` for a single tick) |
| `npm run demo:clear` | Remove all simulated data. Real data is never touched. |
| `npm run user:create -- --email a@b.com --name "A B" --role TECHNICIAN` | Create a user from the CLI (account recovery) |

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | none | PostgreSQL connection string |
| `REDIS_URL` | `redis://localhost:6379` | Used from Phase 2 |
| `SESSION_TTL_HOURS` | `12` | Absolute session lifetime |
| `SESSION_IDLE_MINUTES` | `60` | Idle timeout |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `admin@sentinelos.local` / generated | First administrator, created only when no users exist |
| `DEMO_MODE` | `true` | Shows the Production / Simulated switch |
| `COOKIE_SECURE` | `false` | Set `true` behind HTTPS |

## Roles

| Permission | Administrator | Technician | Viewer |
|---|:-:|:-:|:-:|
| View dashboard, devices, employees | ✓ | ✓ | ✓ |
| Assign owners, groups, tags; maintenance mode | ✓ | ✓ | |
| Decommission devices, manage groups and employees | ✓ | | |
| Manage users, view audit log | ✓ | | |
| Run diagnostics (Phase 4) | ✓ | ✓ | |
| Disruptive commands (Phase 4) | ✓ | | |

## Testing

```powershell
npm test                     # 42 unit tests
```

Integration tests run against a live server:

```powershell
$env:TEST_BASE_URL="http://localhost:3000"; $env:TEST_ADMIN_EMAIL="admin@sentinelos.local"; $env:TEST_ADMIN_PASSWORD="<password>"; npm test
```

These cover health, unauthenticated rejection, bad credentials, cross-origin blocking, sign-in, query validation and logout invalidation.

## Windows agent

The agent arrives in Phase 2 as a .NET 8 Windows Service. It will enrol with a single-use, expiring token, authenticate every request with a per-device secret, send heartbeats and metrics on a configurable interval, reconnect with backoff, and identify itself as SentinelOS software. Installation and configuration steps will be added here with it. The design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#phase-2-design-notes-agent).

## Screenshots

| | |
|---|---|
| ![Devices](docs/screenshots/04-devices.png) | ![Device detail](docs/screenshots/06-device-overview.png) |
| ![Performance](docs/screenshots/07-device-performance.png) | ![Audit log](docs/screenshots/11-audit.png) |

More are in [docs/screenshots](docs/screenshots).

## Troubleshooting

- **`prisma generate` / `migrate` fails to download engines:** Prisma downloads its migration engine from `binaries.prisma.sh` on first use. Allow that host through your proxy or firewall.
- **Everything shows Offline in the Simulated view:** the simulator is not running. Start `npm run demo:simulate`. Devices go offline after 3 missed heartbeats, as real ones would.
- **"Too many sign-in attempts":** wait 15 minutes, or restart the server (rate-limit buckets are in memory in Phase 1).
- **Locked out of every admin account:** `npm run user:create -- --email you@example.com --name "You" --role ADMIN`.

## Project structure

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#2-repository-structure).

## License

SentinelOS is released under the [MIT License](LICENSE). Copyright (c) 2026 Latif Naderi.
Bundled open-source components and their licences are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

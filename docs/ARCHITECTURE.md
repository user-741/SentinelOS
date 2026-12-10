# SentinelOS Architecture

SentinelOS is a local-first Remote Monitoring and Management (RMM) platform for Windows fleets. An IT administrator enrols authorised Windows computers, watches their health in near real time, investigates problems and runs approved, audited remediation from one web console.

This document covers the system design, repository layout, data model, security model and the phased delivery plan.

---

## 1. System overview

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js console<br/>React Server Components + client islands]
  end

  subgraph Server["SentinelOS server (Node.js)"]
    APP[Next.js App Router<br/>pages + route handlers]
    AUTH[Session auth + RBAC]
    AUD[Audit writer]
    ING[Agent ingestion API<br/>Phase 2]
    EVAL[Status + alert evaluator<br/>Phase 3]
    SSE[SSE live stream<br/>Phase 3]
    Q[Command dispatcher<br/>Phase 4]
  end

  PG[(PostgreSQL)]
  RD[(Redis<br/>queues + pub/sub)]

  subgraph Endpoint["Windows endpoint"]
    AG[SentinelOS Agent<br/>Windows service]
  end

  UI -- HTTPS, httpOnly session cookie --> APP
  APP --> AUTH --> PG
  APP --> AUD --> PG
  AG -- HTTPS, device credential --> ING --> PG
  ING --> RD
  EVAL --> PG
  EVAL --> RD
  RD --> SSE --> UI
  Q --> RD
  AG -- long-poll for jobs --> Q
```

**Key decisions**

| Decision | Choice | Why |
|---|---|---|
| Web framework | Next.js 15 App Router, TypeScript | Server Components fetch straight from the database, so dashboards render real data with no client-side API waterfall. Route handlers give a typed JSON API in the same codebase. |
| Database | PostgreSQL 16 via Prisma 7 | Relational integrity for devices, tickets and audit; `DISTINCT ON` and `date_bin` make "latest metric per device" and time-bucketed charts cheap. Prisma 7 runs on the `pg` driver adapter with no native query-engine binary. |
| Sessions | Server-side sessions in Postgres, SHA-256 hashed token in an httpOnly cookie | Instant revocation (disable a user, change a role or password and their sessions end). No JWT replay window. |
| Live updates | Phase 1: visibility-aware 30 s refresh. Phase 3: Server-Sent Events | SSE is one-way, works through proxies and needs no extra library. |
| Queue / fan-out | Redis (Phase 2+) | Command dispatch, SSE fan-out across instances, shared rate-limit buckets. Phase 1 runs without it. |
| Agent | C# .NET 8 Windows Service (Phase 2) | First-class access to WMI/CIM, performance counters, the service control manager and the event log; ships as a single signed executable. |
| Remote desktop | Established protocol through an open-source gateway (Phase 5) | The brief forbids inventing a streaming protocol. Leading option: Apache Guacamole (`guacd`) brokering RDP/VNC, with per-session one-time credentials and an on-device consent prompt raised by the agent. |
| Charts | Recharts | Declarative, themeable, no paid licence. |
| Desktop app | Electron shell + bundled PostgreSQL 18 + the Next.js standalone server | A real Windows program (installer, Start menu, own window and menus) with zero prerequisites. The database runs on 127.0.0.1 with a generated password kept in Windows DPAPI; the console runs on a local port inside the app window. Built and smoke-tested on GitHub Actions (`windows-latest`). |
| Website + app | Progressive Web App (web manifest + service worker) | One codebase serves the website and an installable app on Windows, macOS, Android and iOS, with no store fees and instant updates. The service worker caches only static assets and an offline page; authenticated pages and API data are never written to disk. A packaged desktop wrapper (Tauri) can be added later if a native installer is needed. |

---

## 2. Repository structure

```
sentinelos/
├── prisma/
│   ├── schema.prisma            # Full data model (all phases)
│   ├── migrations/              # SQL migrations (prisma migrate deploy)
│   ├── seed.ts                  # Roles, alert rules, command allowlist, first admin
│   └── command-templates.ts     # PowerShell allowlist with typed parameters
├── scripts/
│   └── create-user.ts           # CLI user creation / recovery
├── src/
│   ├── app/
│   │   ├── (app)/               # Authenticated console (layout = sidebar + top bar)
│   │   │   ├── page.tsx         # Overview dashboard
│   │   │   ├── devices/         # Inventory list + device detail (tabs)
│   │   │   ├── employees/
│   │   │   ├── audit/
│   │   │   └── settings/
│   │   ├── api/                 # Route handlers (JSON API)
│   │   ├── login/
│   │   └── layout.tsx
│   ├── components/              # Design system (ui/), shell, charts, status badges
│   ├── lib/
│   │   ├── auth/                # password.ts, session.ts, rbac.ts
│   │   ├── queries/             # Server-side data access (dashboard, devices, detail)
│   │   ├── device-status.ts     # Pure status / freshness / health-score logic
│   │   ├── audit.ts             # Append-only audit writer
│   │   ├── api.ts               # Route wrapper: errors, validation, same-origin check
│   │   ├── rate-limit.ts
│   │   ├── alerts.ts            # Alert engine (dedupe, auto-resolve, offline sweep)
│   │   ├── agent-*.ts           # Agent schema, ingestion, install command
│   │   ├── posture.ts           # Security checks
│   │   └── validation.ts        # Zod schemas for every write
│   └── middleware.ts            # Unauthenticated redirect at the edge
├── tests/                       # Vitest unit tests + live-server integration suite
├── public/agent/                # The PowerShell agent, installer and uninstaller
├── desktop/                     # Windows desktop app: Electron main, agent gateway, backup, bundled PostgreSQL
├── docs/                        # This file, screenshots
├── docker-compose.yml           # Postgres + Redis (+ optional app container)
└── Dockerfile
```

Phase 2 adds `agent/` (the .NET Windows service and its installer).

---

## 3. Data model

All 25 tables exist from the first migration so later phases add behaviour, not structural rewrites. Every table has timestamps, foreign keys with explicit delete behaviour, and indexes on the columns the UI filters and sorts by.

```mermaid
erDiagram
  Role ||--o{ User : has
  User ||--o{ Session : owns
  User ||--o{ AuditLog : performs
  User ||--o{ EnrollmentToken : issues
  Employee ||--o{ Device : "assigned"
  DeviceGroup ||--o{ Device : groups
  Device ||--o| DeviceCredential : "authenticates with"
  Device ||--o{ DeviceMetric : reports
  Device ||--o{ DeviceHeartbeat : sends
  Device ||--o{ ProcessSnapshot : reports
  Device ||--o{ InstalledApplication : has
  Device ||--o{ WindowsService : runs
  Device ||--o{ NetworkInterface : has
  Device ||--o{ SecurityEvent : logs
  Device ||--o{ Alert : raises
  Device ||--o{ Ticket : "linked to"
  Device ||--o{ RemoteSession : "target of"
  Device ||--o{ CommandExecution : "target of"
  Device ||--o{ AuditLog : "subject of"
  AlertRule ||..o{ Alert : "evaluated into"
  Ticket ||--o{ TicketComment : has
  Ticket ||--o{ Alert : "linked"
  CommandTemplate ||--o{ CommandExecution : "instance of"
  AutomationWorkflow ||--o{ WorkflowRun : runs
  WorkflowRun ||--o{ CommandExecution : contains
```

| Area | Tables | Notes |
|---|---|---|
| Identity | `Role`, `User`, `Session` | Bcrypt (cost 12) password hashes; lockout counters; sessions store only a token hash. |
| Inventory | `Device`, `DeviceGroup`, `Employee` | `agentDeviceId` is the GUID the agent generates at install; `posture` holds its latest security report. |
| Enrolment | `EnrollmentToken`, `DeviceCredential` | Single-use, expiring tokens; per-device secrets (hash only), rotatable and revocable. |
| Telemetry | `DeviceHeartbeat`, `DeviceMetric`, `ProcessSnapshot`, `NetworkInterface`, `InstalledApplication`, `WindowsService`, `SecurityEvent` | `DeviceMetric(deviceId, collectedAt)` index serves both "latest" and history queries. BigInt IDs for high-volume tables. |
| Alerting | `AlertRule`, `Alert` | `dedupeKey` + `occurrences` + rule `cooldownSec` prevent alert storms. |
| Helpdesk | `Ticket`, `TicketComment` | Auto-incrementing human ticket number. |
| Remote ops | `CommandTemplate`, `CommandExecution`, `RemoteSession`, `AutomationWorkflow`, `WorkflowRun` | Commands are only ever instances of allowlisted templates. |
| Audit | `AuditLog` | Append-only. Actor, action, target, device, success, source IP, JSON details. |

### How device status is derived

Status is computed from facts, not stored opinions (`src/lib/device-status.ts`, fully unit-tested):

1. **Maintenance** if an operator enabled maintenance mode.
2. **Offline** if no heartbeat for 3 intervals (minimum 3 minutes). Stale resource numbers are never shown as current for an offline device.
3. **Critical** if an open critical alert exists, or CPU or memory is at least 95%, or disk is at least 95% used.
4. **Warning** at 85% CPU or memory, or 90% disk.
5. Otherwise **Online**.

Freshness is shown separately: **Live** (≤ 1.5 intervals), **Stale** (late but not offline), **Offline**, **No check-in yet**. The health score (0-100) subtracts weighted penalties for resource pressure, staleness and open critical alerts.

---

## 4. Security model

| Control | Implementation |
|---|---|
| Authentication | Email + password, bcrypt cost 12, constant-time path for unknown users, generic error messages. |
| Brute-force protection | Rate limits per IP (20 / 15 min) and per email (8 failures / 15 min); account lockout for 15 minutes after 5 consecutive failures. |
| Sessions | 256-bit random token, SHA-256 hash stored, httpOnly + SameSite=Lax cookie (Secure in production), absolute lifetime and idle timeout. Role change, disable and password change revoke sessions. |
| Authorisation | Central permission catalogue (`rbac.ts`). Every route handler calls `requirePermission(...)`; pages hide controls the role cannot use, and the API enforces regardless. |
| CSRF | SameSite cookies plus an Origin check on every state-changing request. |
| DNS rebinding | The desktop console only answers requests whose Host is 127.0.0.1, localhost or [::1] (421 otherwise). Server installs set `SENTINEL_ALLOWED_HOSTS`. |
| API | `/api/v1` is GET-only. Bearer tokens (`sos_<prefix>_<secret>`, 192-bit) are stored as SHA-256 hashes, act with their owner's role, can expire, are rate limited (600 a minute) and revocable. The gateway doesn't forward `/api/v1`. |
| Input validation | Zod schemas with `.strict()` on every write (no mass assignment), constrained list/query parameters, tag and ID formats. |
| Injection | Prisma parameterises all queries; the few raw SQL queries use tagged templates. PowerShell input only reaches scripts through typed `param()` blocks validated by regex/enum/range, and is never concatenated into script text (tested). |
| Headers | CSP, `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, permissions policy, no `X-Powered-By`. |
| Audit | Every privileged action and every sign-in attempt is logged with actor, target, device, result and source IP. Audit write failure fails the request. |
| Safety guards | Cannot demote or disable yourself; cannot remove the last active admin; removing a device requires typing its hostname. |
| Secrets | Environment variables only; nothing secret is shipped to the browser. |
| Out of scope by design | No stealth access, hidden surveillance, credential collection, security bypasses, silent software installs or unauthorised persistence. The agent will identify itself, run as a visible service and show a consent prompt for remote sessions. |

---

## 5. Delivery status

| Area | Status |
|---|---|
| Console, database, authentication, roles, audit, dashboard, inventory | Done (0.1) |
| Windows desktop app with bundled PostgreSQL | Done (0.1) |
| Agent (PowerShell), enrolment codes, pinned HTTPS gateway, check-ins | Done (0.2) |
| Security posture, alerts (thresholds, dedupe, auto-resolve, offline sweep) | Done (0.2) |
| Remote commands from the allowlist, with confirmation and audit | Done (0.2) |
| Tickets, software inventory, CSV exports, backup and restore, tray | Done (0.2) |
| Change timeline (What changed?) with alert correlation | Done (0.3) |
| Two-step sign-in (TOTP, recovery codes, admin reset) | Done (0.3) |
| Patch management (Windows Update API), software deployment (winget, MSI), automation (schedules, alert triggers), notifications (SMTP, Teams, Slack, Discord, webhooks), Remote Desktop via RDP | Done (0.4) |
| Background jobs on the agent (long commands run detached, one at a time) | Done (0.4) |
| Troubleshoot fixes with before and after checks, Security Centre on Microsoft Defender, Active Directory account checks, employee pages, read-only API, agent watchdog and health, automatic backups | Done (0.5) |
| Staff portal (own HTTPS port 47330), email to ticket (IMAP), requester emails, SLAs, Microsoft 365 / Entra ID, remote access over a VPN, isolation, safe DNS, website and app blocking, report builder, optional local AI assistant (Ollama), Mac and Linux agent, code-signing options | Done (0.6) |
| Browser-based remote screen (no RDP client), security checks on Mac and Linux, a signed release | Not started |

### Ports in the desktop app (0.6)

| Port | Listens on | Serves |
|---|---|---|
| 47310 | 127.0.0.1 | The console. Never reachable from the network. |
| 47320 | All addresses | Agent gateway: only `/api/agent/*` and `/agent/*.ps1` / `*.sh`, pinned self-signed certificate. |
| 47330 | All addresses | Staff portal: only `/portal` pages, its static files, sign-in and `/api/portal/*`, with its own certificate that the Windows agent can trust for the "Get IT help" shortcut. |

### Mac and Linux agent (0.6)

`public/agent/agent.sh` is bash 3.2 compatible (macOS's version) and uses only curl, awk, sed and openssl. curl pins the console's public key (`--pinnedpubkey`), the credential is sent from a root-only header file so it never appears in the process list, and jobs come from `/api/agent/shell-jobs` as base64 lines. Script parameters reach scripts only as `SENTINEL_<NAME>` environment variables, already validated against the template. Templates have a `platforms` list, and the server refuses to queue a script on a system it isn't written for.

### Agent data flow (0.2)

```mermaid
sequenceDiagram
  participant A as Agent (scheduled task, every minute)
  participant G as Gateway :47320 (HTTPS, pinned cert)
  participant C as Console (127.0.0.1)
  participant D as PostgreSQL
  A->>G: POST /api/agent/checkin (Bearer device credential)
  G->>C: forward (agent endpoints only)
  C->>D: compare with last report, record DeviceChange rows
  C->>D: facts, metric, heartbeat, inventory, posture
  C->>D: evaluate alerts (open / refresh / resolve)
  C-->>A: pendingJobs, inventoryWanted
  A->>G: POST /api/agent/jobs (if jobs are waiting)
  A->>G: POST /api/agent/jobs/:id (result)
```

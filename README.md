<img src="docs/screenshots/icon.png" alt="" width="64" height="64" />

# SentinelOS

Monitor and support the Windows computers you look after, from one desktop app. See each PC's health, security and software, get alerted when something goes wrong, run approved fixes remotely, and track the work in tickets. Macs and Linux computers can be added too.

![The SentinelOS overview: a list of what needs attention, ordered by urgency, next to the state of every computer](docs/screenshots/overview.png)

![License: MIT](https://img.shields.io/badge/license-MIT-blue) ![Windows, Mac and Linux](https://img.shields.io/badge/agents-Windows%20%7C%20macOS%20%7C%20Linux-0078d4)

## What it does

| Area | What you get |
|---|---|
| **What changed?** | SentinelOS compares every report from a PC with the one before and keeps a timeline of what changed: apps installed, updated, downgraded or removed, services added or set to a different startup type, Windows updates, security settings turned on or off, memory, disk and IP address changes. Every alert shows what changed on that PC in the 24 hours before it started, with the likeliest causes marked, and tickets created from an alert include the same list. Exportable to CSV. |
| **Devices** | Every enrolled PC with live status (Online, Warning, Critical, Offline, Maintenance), health score, CPU, memory, disk, owner, group and tags. Search, filter, sort and export to CSV. |
| **Device details** | 14 tabs: overview, security checks, alerts, changes, troubleshoot, remote commands, performance history (1 hour to 7 days), hardware, processes, installed apps, Windows services, network, event log and activity. |
| **Security posture** | Checks every PC for antivirus on and up to date, firewall on, BitLocker encryption, and recent Windows updates, with plain instructions to fix anything that fails. The dashboard shows how many PCs are compliant. |
| **Alerts** | Raised automatically for sustained high CPU or memory, low disk space, stopped critical services, and PCs that stop checking in. Acknowledge, assign, resolve, or turn into a ticket. Alerts close themselves when the problem clears, and thresholds are adjustable. |
| **Troubleshoot** | One tab per PC with fixes for the problems people actually call about: websites won't load, no internet, printing stuck, Windows Update broken, wrong clock, damaged system files, disk full. Each fix checks first, changes only what's wrong, checks again and shows a before and after table, so you know it worked. Fixes that match a PC's open alerts are suggested at the top. |
| **Remote commands** | Run approved PowerShell diagnostics (disk space, network tests, DNS, services, event logs, installed software, uptime) and see the output. Restarting a service or the PC asks for confirmation. Free-form scripts are never accepted. |
| **Tickets** | A built-in helpdesk with priority, status, assignee, linked device and alerts, replies and internal notes, and history. Resolving a ticket requires a resolution note. |
| **Staff portal and email** | Staff raise and follow their own tickets in a simple portal on your network, from a "Get IT help" desktop shortcut the agent can add. Emails to your helpdesk mailbox become tickets, and replies land on the right ticket. The person gets an email when their ticket is created, answered and resolved. |
| **Ticket deadlines (SLAs)** | Time to first reply and to resolve for each priority, counted in your working hours, paused while waiting on the requester. Tickets show when they're due, there's an Overdue view, and your alert channels hear about tickets about to go late. |
| **Microsoft 365** | Check a person's Microsoft 365 / Entra ID account from their employee page: blocked or not, last sign-in, sign-in methods and licences, explained in plain words. Unblock sign-in or sign them out everywhere. Uses an app registration you create; passwords are never touched. |
| **Windows updates** | See which PCs are missing security and other updates, then install them on one PC or many, with an optional restart after a 10-minute warning. Feature upgrades and drivers are never included. |
| **Software** | Every application across all PCs, with versions and CSV export. Install or remove apps on PCs, groups or every PC from an app library: winget packages (common apps are one click) or MSI files from an https link, checked by SHA-256 before anything runs. |
| **Automation** | Run an approved command on a schedule (every few hours, daily or on chosen days) or on a PC when an alert opens there, and optionally open a ticket: restart a critical service that stopped, free up disk space, run a full Defender scan when a threat is found, install security updates every Sunday. Every run is recorded. |
| **Notifications** | Alerts by email, Microsoft Teams, Slack, Discord or any webhook, with what changed on the PC beforehand. Bursts of alerts arrive as one summary. |
| **Remote access** | Built-in remote control: see and control the screen of whoever is signed in, inside SentinelOS, on every Windows edition including Home. Nothing is installed on either computer, and the person at the PC always sees a banner with your name and a Stop sharing button. Or use Windows' own Remote Desktop on Pro PCs: it goes through SentinelOS, so it works on any network with nothing opened on the PC. SentinelOS can turn it on (with Network Level Authentication), opens Remote Desktop Connection for you, and records who connected and why. |
| **Outside the office** | With your own free SentinelOS Relay, Windows PCs check in, run commands and take remote control from any network, with nothing to install and no ports to open. The relay only carries encrypted traffic: PCs still check your console's certificate inside it, so it can't read or change anything. See [docs/RELAY.md](docs/RELAY.md). Also works over any VPN you choose (Tailscale, NetBird, ZeroTier, WireGuard, Headscale). Agents report their VPN address and learn the console's new addresses, and Remote desktop offers the VPN address when a PC isn't on your network. Nothing is opened to the internet. |
| **Security Centre** | Works with Microsoft Defender instead of replacing it. One page for threats Defender found and couldn't deal with, real-time protection or the firewall turned off, BitLocker, missing updates, unexpected local administrators, and remote access tools like AnyDesk or TeamViewer that your team hasn't approved. Start a Defender scan or definition update on many PCs at once. |
| **Protection** | Isolate a PC that may be infected (only SentinelOS can still reach it, and it can release itself after some hours), turn on safe-browsing DNS, block websites, and block apps with AppLocker, in audit mode first. |
| **Reports** | Build your own report on PCs, alerts, tickets, software, updates or changes: pick columns, filters and grouping, save it, share it with the team and download CSV. Eight ready-made reports to start from. |
| **AI assistant (optional)** | Explains an alert and its likely cause, summarises a PC's health and drafts ticket replies, using a free model on your own computer or server through Ollama. Nothing goes to an AI company, and a person always checks and sends. |
| **Mac and Linux** | A small agent for macOS 12+ and Linux reports health, alerts, installed software and processes, and runs Mac and Linux scripts (system information, disk usage, logs, updates, restart a service). |
| **Active Directory** | Check why someone can't sign in: SentinelOS explains locked, disabled, expired and must-change-password accounts in plain words, names the device the wrong passwords came from, and offers the fix (unlock, enable, disable, require a new password at next sign-in). It runs through the agent on a domain controller or a PC with the AD tools, so no domain credentials ever reach SentinelOS, and it never sees or sets a password. |
| **Employees** | Each person's page shows their PCs and how healthy they are, their tickets, open alerts, recent changes and their Windows account, in one place. Tickets can say who they're for. |
| **API** | A read-only REST API for devices, alerts, tickets, changes, missing updates, software and employees, with paging, for Power BI, spreadsheets and your own scripts. Tokens are created in Settings, shown once and stored only as a hash. |
| **Agent recovery** | A watchdog task puts the agent back if its task was deleted, turned off or stuck, and reports what it repaired. Each PC's page shows the agent's health: failed runs, the last error, run time and repairs. |
| **Audit log** | Every sign-in, change and command, recorded with who did it, when, which device and whether it worked. Exportable to CSV. |
| **Users and roles** | Administrator, Technician and Viewer roles, plus Staff for the portal, enforced on the server for every action. |
| **Two-step sign-in** | Optional sign-in codes from an authenticator app (Microsoft Authenticator, Google Authenticator, Authy and others), with 10 one-time recovery codes. Administrators can reset it for someone who lost their phone. |
| **Backup** | Automatic backups every 6 hours (the last 7 are kept), plus back up and restore by hand from the File menu. An administrator who forgot their password can be reset from the Help menu on the computer that runs SentinelOS. |

## Screenshots

| | |
|---|---|
| ![Devices](docs/screenshots/devices.png) | ![A device](docs/screenshots/device.png) |
| Every computer, its status, security and use | One computer: health, history and everything about it |
| ![Security](docs/screenshots/security.png) | ![A ticket](docs/screenshots/ticket.png) |
| Threats, protection that's off, unapproved tools | Tickets with deadlines, replies and internal notes |
| ![Dark theme](docs/screenshots/overview-dark.png) | ![On a phone](docs/screenshots/phone.png) |
| Dark theme follows Windows | Works on a phone or tablet |

Screenshots show a test network of 14 computers.

## Get started

1. **Install SentinelOS** on the computer you'll manage from: run `SentinelOS-Setup-x.y.z.exe` (from [Releases](https://github.com/user-741/SentinelOS/releases), or [build it](#building-from-source)). It installs for your Windows user, with no administrator rights needed, and runs its own private database.
2. **Create your administrator account** on the first screen.
3. **Add a computer.** Click **Add device**, then **Create install command**. On the PC you want to monitor, right-click Start, choose **Terminal (Admin)**, paste the command and press Enter. The PC appears within a minute.
   - Can't paste? Use **Download installer file**, copy it over on a USB stick, then right-click it and choose **Run as administrator**.
   - Adding several PCs? Choose "Up to 10" or "Up to 50" computers and use the same command on each one.
   - If Windows asks whether to allow SentinelOS on your network, choose **Allow**. Computers can't connect otherwise.
4. **Keep it running.** Closing the window keeps SentinelOS in the system tray, so PCs keep checking in. Right-click the tray icon and tick **Start when I sign in** so it's always running.

![Adding a computer: one command to paste on the PC](docs/screenshots/add-device.png)

The installer isn't code-signed yet, so Windows SmartScreen may say "Windows protected your PC". Choose **More info**, then **Run anyway**.

## The agent

The SentinelOS agent is plain PowerShell that ships with every copy of Windows, so the PC needs nothing extra. It installs:

- a folder at `C:\ProgramData\SentinelOS\Agent`, readable only by administrators;
- a scheduled task named **SentinelOS Agent**, visible in Task Scheduler, that runs every minute as SYSTEM;
- a second task, **SentinelOS Agent Watchdog**, that runs every 30 minutes and repairs the first one if it was deleted, turned off or stuck.

Every minute it reports CPU, memory, disk and network use. Every hour, and a few minutes after install, it also reports installed apps, services, processes, network adapters, recent failed sign-ins and system errors, and the security checks. It runs commands only when a technician requests an approved one. Between check-ins it keeps a connection open to SentinelOS, so a command starts within a few seconds of being requested.

It does **not** record the screen or keystrokes, read personal files, look at browsing, or collect passwords, and it doesn't hide itself. [PRIVACY.md](PRIVACY.md) lists exactly what it collects.

**Requirements:** Windows 10, Windows 11 or Windows Server 2016 or later. PowerShell must not be locked down by policy (Constrained Language Mode or an `AllSigned` execution policy set by Group Policy).

**Removing it:** remove the device in SentinelOS and the agent uninstalls itself at its next check-in. You can also run `C:\ProgramData\SentinelOS\Agent\uninstall.ps1` as administrator. With agent protection on (the default), it asks for the PC's removal code, which administrators find on the PC's Security tab.

**Agent protection:** people who aren't administrators can never stop or remove the agent. With protection on, administrators on the PC can't either: the agent's folder and scheduled tasks can only be changed by Windows itself (SYSTEM), every change found is undone and raises an alert, and removing it on the PC needs the removal code. An administrator who is set on it can still get round this, as with any agent that doesn't install a signed kernel driver. If that happens the PC stops checking in and you get an alert. The best protection is to give staff standard accounts; the Security tab lists who is an administrator on each PC.

**Mac and Linux:** in Add device, choose **Mac or Linux** and paste the command into Terminal. It needs `sudo`, plus curl, awk, sed and openssl, which every supported system has. The agent is a bash script in `/var/lib/sentinelos` (Linux, run every minute by a systemd timer or cron) or `/Library/Application Support/SentinelOS` (Mac, a launchd daemon). Like the Windows agent it only trusts your console's own key. Security checks, Remote Desktop, isolation, app blocking and Windows updates are Windows only for now.

## Security

| | |
|---|---|
| Console | Listens on `127.0.0.1` only. Nothing on your network can open the sign-in page. |
| Agent connections | A separate HTTPS port (47320) accepts only the agent's endpoints. Its certificate is generated on your computer, and its SHA-256 fingerprint is built into every install command, so agents only ever talk to your console. |
| Enrolment | One-time codes (192-bit, single-use or limited-use, expire in 24 to 72 hours). Each PC then gets its own secret, and only a hash of it is stored. |
| Accounts | Passwords hashed with bcrypt; optional two-step sign-in (time-based codes, each usable once); lockout after 5 failed attempts, counting wrong codes; rate limiting; sessions end after inactivity, and immediately when a user is disabled or their role changes. |
| Automation and deployment | Automations can only run approved commands, and only administrators can create them. MSI installs are refused unless the downloaded file matches its SHA-256. Removing software is administrator-only. Long commands run one at a time per PC. |
| Notifications | Webhook links and the email server password are encrypted with the same DPAPI-protected key as two-step secrets, and webhook links must be https. |
| Remote access | Remote control runs only while a technician or administrator is watching, after they give a reason (recorded in the audit log). The console makes a one-time pass for each side, signed with a secret the desktop app creates at every start; each works once, for five minutes. The PC connects over the pinned agent gateway; the viewer only from the console window, on a port that listens on this computer alone. The helper on the PC is part of the signed session command, runs as the signed-in user (never as SYSTEM), shows a banner with the technician's name and a Stop sharing button, and stops after an hour. Remote Desktop uses Network Level Authentication; you sign in with an account on the PC. Through SentinelOS, Remote Desktop Connection connects to a port on this computer that takes one connection, for one session; the PC side (part of a signed command, also with a one-time pass) connects out over the pinned gateway or the relay and passes data only to the PC's own Remote Desktop service. |
| Commands | Only allowlisted scripts run. Parameters are typed and validated on both the server and the PC, and are never pasted into script text. Disruptive commands need confirmation; destructive ones are administrator-only. |
| Data at rest | The database password, certificate key and agent credentials are encrypted with Windows DPAPI. Two-step keys are encrypted with AES-256-GCM using a key kept with DPAPI; recovery codes are stored only as hashes. |
| API | Read-only. Tokens act with their owner's role, can expire, are stored as SHA-256 hashes, are rate limited and can be revoked. The API isn't reachable through the agent port. |
| Browser attacks | The console only answers requests addressed to this computer, which blocks DNS-rebinding attacks from web pages, and every change must come from the console's own pages. |
| Active Directory | Account checks and fixes run on your own domain-joined PC as approved commands with a validated user name. SentinelOS never handles a domain password or a user's password. |
| Staff portal | Served on its own HTTPS port (47330) that allows only the portal's pages and actions. Staff accounts can only see and reply to their own tickets, never internal notes, devices or the console. Invite links are single-use and expire after 7 days. |
| Microsoft 365 and email | The app secret and mailbox password are encrypted like the other secrets. Microsoft 365 permissions are the minimum needed, blocking sign-in is administrator-only, and every action is recorded. |
| AI assistant | Off by default. It sends the alert, PC or ticket details only to the Ollama address you set, warns if that address isn't on your network, never includes credentials, and can't run anything. |
| Signed agent code | Agents only run updates and scripts signed with the SentinelOS release key, which is kept offline by the maintainer and never on a console. A console that was taken over can't make agents run anything that wasn't released. See [docs/SIGNING.md](docs/SIGNING.md). |
| Two-step sign-in | Can be made compulsory for everyone. Until someone sets it up, nothing in the console loads for them and their API tokens don't work. |
| Agent protection | Removal codes are random, different for each PC, encrypted in the database and stored on the PC only as a slow (PBKDF2) hash that only SYSTEM can read. Showing a code is administrator-only and recorded. Five wrong codes lock removal on that PC for an hour. A reinstall only unlocks the agent with a valid install command from SentinelOS. |
| Isolation and blocking | Isolation keeps the connection to SentinelOS open and undoes itself if it would cut the PC off. App blocking refuses to touch PCs that already have AppLocker rules from someone else. |
| Exports | CSV cells are protected against spreadsheet formula injection. |
| Audit | Every privileged action is logged, and a failed audit write blocks the action. |

## Where things are

| | |
|---|---|
| Your data | `%APPDATA%\SentinelOS\data` (File > Open Data Folder). Kept if you uninstall. |
| Logs | `%APPDATA%\SentinelOS\logs` (File > Open Logs Folder) |
| Backups | Automatic: `%APPDATA%\SentinelOS\backups` (File > Open Automatic Backups). By hand: File > Back Up Database. Includes everything except performance history older than 7 days. |
| Help | The **Help** page inside the app answers the common questions. |

## Building from source

Requirements: Node.js 22. The Windows installer can be built on Windows or Linux (no Wine needed).

```powershell
npm ci
npx prisma generate
npm test                     # unit tests
npm run desktop:build:win    # installer in desktop\dist
```

To sign the app and installer, see [CODE_SIGNING.md](CODE_SIGNING.md) (a free option for open source, Microsoft Artifact Signing, or a certificate on a token). Unsigned installers work, but Windows SmartScreen warns about them.

Development with a separate PostgreSQL: copy `.env.example` to `.env` (set `SENTINEL_DATA_KEY`), then `npm run db:migrate`, `npm run db:seed` and `npm run dev`.

The included GitHub Actions workflow can build the installer on Windows and publish it when a version tag (`v*`) is pushed.

### Running as a server instead

SentinelOS also runs as a normal web server (see `Dockerfile` and `docker-compose.yml`). Put it behind an HTTPS reverse proxy and set `SENTINEL_AGENT_URLS` to the public HTTPS address agents should use. With a trusted certificate, install commands don't need a pinned fingerprint.

## Tests

```powershell
npm test                                   # 248 unit tests
node tests/e2e/agent-e2e.mjs               # 60 end-to-end checks against a running app
node tests/e2e/two-step-e2e.mjs            # 25 end-to-end checks of two-step sign-in
node tests/e2e/features-e2e.mjs            # 60 end-to-end checks of updates, deployment, automation, notifications and remote desktop
node tests/e2e/v5-e2e.mjs                  # 55 end-to-end checks of security, troubleshooting, Active Directory, employees and the API
node tests/e2e/helpdesk-e2e.mjs            # 65 checks of the staff portal, SLAs and email (IMAP_PORT etc. for email-to-ticket)
node tests/e2e/m365-e2e.mjs                # 23 checks of Microsoft 365 against a fake Graph server
node tests/e2e/v6-e2e.mjs                  # 29 checks of VPN access, isolation, protection and reports
node tests/e2e/protection-e2e.mjs          # 22 checks of agent protection, tamper alerts and removal codes
node tests/e2e/require-two-step-e2e.mjs    # 18 checks of compulsory two-step sign-in
node tests/e2e/remote-control-e2e.mjs      # 25 checks of built-in remote control through the relay
node tests/e2e/relay-e2e.mjs               # 32 checks of PCs away from your network, through a local relay (cd relay && npx wrangler dev)
node tests/e2e/ai-e2e.mjs                  # 22 checks of the AI assistant against a fake Ollama server
sudo node tests/e2e/linux-agent-e2e.mjs    # 30 checks that install the real Mac and Linux agent on this Linux computer, including refusing unsigned code
```

The end-to-end suite acts exactly like a real agent. It checks enrolment, code reuse, certificate pinning, check-ins with PowerShell-shaped data, compliance, the change timeline, alerts opening and closing, remote commands, tickets, CSV exports, and device removal. Set `EMAIL` and `PASSWORD` to an administrator account first. See [docs/QA-REPORT.md](docs/QA-REPORT.md) for the latest results, including the load tests.

## Privacy, security reports and contributing

- [PRIVACY.md](PRIVACY.md): what SentinelOS collects, where it's kept, and what it never collects.
- [SECURITY.md](SECURITY.md): how to report a vulnerability.
- [Code signing policy](CODE_SIGNING.md): who signs releases, and how.
- [docs/SIGNING.md](docs/SIGNING.md): how the agent checks that updates and scripts are genuine.
- [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE), Copyright (c) 2026 Latif Naderi. Bundled open-source components are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

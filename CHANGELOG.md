# Changelog

## 0.8.1 (December 2026)

Includes everything in 0.8.0 (not released separately), plus Remote Desktop through SentinelOS and faster remote control. The Windows agent updates itself to 0.8.3.

## 0.8.0 (December 2026)

Added
- SentinelOS Relay: Windows PCs check in, run commands, update and take remote control from any network (home, a hotel, 4G, a customer's office), with nothing to install and no ports to open. It also works when the computer running SentinelOS moves. You run your own relay on Cloudflare's free plan with one click (relay/deploy-relay.cmd), then paste its address in Settings > Device connections. See docs/RELAY.md.
- The relay only carries encrypted bytes: PCs run their usual TLS connection, pinned to the console's certificate, inside it. It can't read, change or fake anything, stores nothing, and only reaches the agent endpoints. Only your console can use its relay address, because it signs in with its own key.
- Remote Desktop through SentinelOS: Windows' own Remote Desktop to Pro PCs now goes through SentinelOS (directly or through the relay), so it works on any network with nothing opened on the PC. The PC only passes data to its own Remote Desktop service, and Windows sign-in is still required.
- Remote control is faster over slower or longer connections: the PC keeps two screen updates on the way instead of one.
- PCs try the console directly first, then the relay, and check every 5 minutes whether they're back on a network where it answers directly. The Windows agent updates itself to add this.

## 0.7.6 (December 2026)

Faster
- Commands, scripts and remote control now start within a few seconds instead of waiting for the PC's next check-in. Between check-ins each agent keeps a connection open to SentinelOS, which tells it the moment something is queued. The Windows agent updates itself to 0.8.1 and the Mac and Linux agent to 0.7.1 to add this.

Security
- Updated PostCSS, node-tar, minimatch and effect to versions without known vulnerabilities. npm audit reports none in the packages SentinelOS ships.

## 0.7.5 (December 2026)

Fixed
- Installing the agent stopped with "Missing closing ')' in expression" since 0.7.2, because of a typo in install.ps1. Every PowerShell script, including every command, is now checked for this kind of mistake before each release.
- Copy buttons didn't copy, and remote control couldn't connect: the console window runs at localhost, and the desktop app only trusted 127.0.0.1.

## 0.7.4 (December 2026)

Added
- Built-in remote control for every Windows edition, including Home: see and control the screen of whoever is signed in, right inside SentinelOS, with nothing installed on either computer. The person at the PC always sees a banner with the technician's name and a Stop sharing button. Sessions need a reason, are recorded in the audit log, use one-time passes, and end after an hour. The PC connects over the pinned agent gateway; the viewer only works from the console window.
- The Remote desktop button is now Remote access, with remote control and Windows Remote Desktop together.

Fixed
- Updating could stop with "Error opening file for writing" because the old version's database was still running. The installer now stops it cleanly first.

## 0.7.3 (December 2026)

Security
- Agents only run code signed with the SentinelOS release key: their own updates, and command scripts in the signed list of approved scripts, whose parameter rules also come from that list. The key never sits on a console, so even someone who takes over a console or its database can't make agents run anything else. Refused code raises an alert. See docs/SIGNING.md. The Windows agent updates itself to 0.8.0 and the Mac and Linux agent to 0.7.0 to add this.
- Two-step sign-in can be made compulsory for everyone (Settings > Console users). Until someone sets it up, nothing in the console loads for them, and their API tokens stop working. They can't turn it off while it's compulsory.
- The browser tab title on a device page no longer looks up the device before checking who is signed in.
- Code signing policy for the SignPath Foundation application.

## 0.7.2 (December 2026)

Added
- Agent protection for Windows PCs, on by default (Settings, Device connections). Administrators on the PC can't change, stop or delete the agent's files and scheduled tasks. Anything they manage to change is put back within minutes and raises a critical "Someone tried to stop or remove SentinelOS" alert, which stays open until you deal with it.
- Each PC has its own removal code (PC > Security > Agent protection). uninstall.ps1 asks for it when protection is on, and SentinelOS records the removal. Removing the PC in SentinelOS still always works.
- If a protected PC stops checking in, the alert says the agent may have been removed by force.
- The agent updates itself to 0.7.0 to add this.

## 0.7.1 (December 2026)

Fixes found by testing on a real Windows 11 Home PC.

Fixed
- Isolating a PC now really cuts it off. The old rules could be overridden by allow rules already on the PC, so some PCs could still reach the internet. Isolation now uses block rules, checks that the internet is unreachable, and reports a failure if another firewall lets traffic through.
- Website blocking now works in Chrome, Edge, Brave and Firefox. They used their own secure DNS and skipped the block. Browsers that are already open need closing and opening again.
- Remote Desktop commands are no longer offered for Windows Home PCs, which can't accept Remote Desktop.
- Script errors show just the message, without PowerShell's file path and error codes.
- Activity and the audit log show readable actions and details instead of raw codes and JSON.
- Confirmations use the app's own dialog instead of the browser's.
- A PC's command history and isolation status update by themselves while a command runs.
- "Get computer information" shows a readable start time. "1 days ago" now reads "yesterday".
- The 0.7.0 app reported itself as 0.6.0. The build now refuses to package an out-of-date app.

## 0.7.0 (December 2026)

Changed
- New look throughout: a light theme by default with a dark theme that follows Windows (switch in the top bar), IBM Plex type, a navy sidebar with grouped navigation, and calmer tables, panels and controls. See docs/DESIGN.md.
- The overview now opens with "Needs attention": threats, critical alerts, late tickets, isolated PCs, protection that's off, unapproved remote tools, full disks, long-offline PCs and unassigned tickets, most urgent first, each with a link to deal with it.
- Figures on the Security, Updates and device pages sit in one summary strip instead of separate cards.
- Reports show readable values ("Offline", "At risk") instead of codes, in previews and CSV files.
- The device summary leads with the owner and last check-in.

Added
- The SentinelOS mark: a new app icon, taskbar and tray icons drawn for small sizes, web app icons, a branded start-up screen and branded installer pages.
- New README screenshots.

Fixed
- Two contrast problems found by the accessibility scan (amber badges and the sign-in panel).

## 0.6.0 (December 2026)

Added
- Staff portal: staff raise, follow and reply to their own tickets on your network (HTTPS port 47330), from an invite link or a "Get IT help" shortcut the agent can add.
- Email to ticket: a helpdesk mailbox (IMAP) turns new emails into tickets and replies into comments. Requesters get emails when their ticket is created, answered and resolved.
- Ticket SLAs: time to first reply and to resolve per priority, in working hours, paused while waiting on the requester, with an Overdue view and warnings to your alert channels. Replies and internal notes are now separate.
- Microsoft 365 / Entra ID account checks on employee pages, with unblock sign-in and sign out everywhere (block is administrator-only).
- Remote access outside the office through any VPN: agents report VPN addresses and learn new console addresses, and Remote desktop offers Connect over.
- Protection: isolate a PC from the network (with automatic release), safe-browsing DNS, website blocking, and app blocking with AppLocker in audit or enforce mode.
- Report builder with columns, filters, grouping, saved and shared reports, CSV download and eight ready-made reports.
- Optional AI assistant using a local Ollama model: explain an alert, summarise a PC, draft a ticket reply.
- Mac and Linux agent (bash) with pinned enrolment, health, software, processes, events (Linux), self-update, removal and nine Mac and Linux scripts.
- Code signing options: Windows certificate store and Microsoft Artifact Signing, plus CODE_SIGNING.md.

Changed
- The agent has its own version number, so agents only download a new script when the script changed. 0.5.1 agents re-downloaded it every minute.
- Device pages hide Windows-only tabs on Mac and Linux, and scripts are only offered for the systems they run on.

## 0.5.1 (December 2026)

Fixed
- Buttons that save something (acknowledging an alert, changing a ticket's status, deactivating an employee, approving a remote tool and others) could leave the old data on screen, so the click looked ignored and a second click often failed. Two causes: the console compressed page updates, which broke Next.js's streamed updates on larger pages, and Next.js 15.5 sometimes stopped applying a streamed update part-way. Compression is now off for the console (it runs on this computer or behind your own web server) and page updates are read in one piece.
- Buttons now stay busy until the change is on screen, instead of looking finished while the page was still loading.
- Ticket status, priority and assignee, and user roles, show your choice straight away instead of jumping back to the old value while saving.
- Copy buttons now say "Copied", fall back to another way of copying when the clipboard isn't available, and work in the desktop app, which used to refuse clipboard access.
- Downloads (the agent installer, Remote Desktop files, recovery codes) could be cancelled before they started.
- Editing an employee no longer clears their Windows sign-in name.
- The Refresh button, opening a past command, cancelling a queued command and signing out now show that they're working.

## 0.5.0 (December 2026)

Added
- Troubleshoot tab with verified fixes: DNS, network, printing, Windows Update, clock, system files (SFC and DISM), disk space and recent errors. Each fix reports its checks before and after.
- Security Centre built on Microsoft Defender: active threats, protection or firewall off, BitLocker, missing updates, unexpected local administrators and unapproved remote access tools, with bulk Defender scans and definition updates. New alerts: Defender threat, protection off, agent problem, remote access tool.
- Active Directory account checks with plain explanations, plus unlock, enable, disable and require a password change. Runs through the agent on a domain-joined PC; no passwords or domain credentials are handled.
- Employee pages bringing together a person's PCs, tickets, alerts, changes and Windows account. Tickets can name the employee they're for.
- Read-only REST API (`/api/v1`) with paging and API tokens managed in Settings.
- Agent watchdog task that repairs the agent, and an agent health card on each PC.
- New commands: Defender quick and full scan, definition update, repair the agent, remove a Windows update.
- Automatic backups every 6 hours (7 kept), administrator password reset from the Help menu, automations that also open a ticket, a restore point before installing Windows updates, and a check for new versions (can be turned off).
- PRIVACY.md, SECURITY.md and CONTRIBUTING.md.

Changed
- The console refuses requests addressed to any host name other than this computer (DNS-rebinding protection). Server installs list their host names in `SENTINEL_ALLOWED_HOSTS`.
- Red buttons use a darker red for readable contrast.
- nodemailer updated to 10.6.5.

## 0.4.0

Windows updates, software deployment (winget and MSI), automation, notifications (email, Teams, Slack, Discord, webhooks), Remote Desktop, background jobs and agent self-update.

## 0.3.0

The "What changed?" timeline, alerts with likely causes, and two-step sign-in.

## 0.2.0

Real Windows agent with pinned HTTPS enrolment, security checks, alerts, approved remote commands, tickets, software inventory, CSV exports, tray, and backup and restore.

## 0.1.0

First desktop app with a bundled database.

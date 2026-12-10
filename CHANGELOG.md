# Changelog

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

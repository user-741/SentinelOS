SentinelOS for Windows (64-bit). Download **SentinelOS-Setup-*.exe** below and run it.

**What's new in 0.4.0**
- **Windows updates:** see which PCs are missing updates and install them on one PC or many, with an optional restart after a 10-minute warning.
- **Software deployment:** install or remove apps on many PCs from an app library (winget packages, or MSI files checked by SHA-256).
- **Automation:** run approved commands on a schedule, or automatically when an alert opens (for example, restart a critical service that stopped).
- **Notifications:** alerts by email, Microsoft Teams, Slack, Discord or any webhook, including what changed on the PC beforehand.
- **Remote desktop:** connect with Windows' own Remote Desktop; SentinelOS can turn it on and records every connection.
- Long commands run in the background on each PC, so it keeps checking in while they work. Agents update themselves.
- Exports of any size; the Updates page is paged for large fleets.

**What's new in 0.3.0**
- **What changed?** Every PC now has a Changes tab showing what changed and when: apps installed, updated, downgraded or removed, services, Windows updates, security settings turned on or off, and network changes.
- Every alert shows what changed on that PC in the 24 hours before it started, with the likeliest causes marked. Tickets created from an alert include the list.
- Recent changes across all PCs on the Overview, and a CSV export.
- **Two-step sign-in** with an authenticator app, recovery codes, and an administrator reset.
- Installed software and security checks now refresh every hour instead of every 6 hours. Agents update themselves.
- Accessibility fixes: labelled filters, better contrast, keyboard access to wide tables and pagination.

**Also in 0.2.0**
- Add real computers with a one-line install command, security checks, automatic alerts, approved remote commands, helpdesk tickets, a software inventory, CSV exports, tray, and backup and restore.

**Good to know**
- The installer is not code-signed yet, so Windows SmartScreen may show "Windows protected your PC". Choose **More info**, then **Run anyway**.
- Your data is stored in `%APPDATA%\SentinelOS` and is kept if you uninstall. Earlier data is upgraded automatically.
- Released under the MIT License.

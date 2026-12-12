SentinelOS for Windows (64-bit). Download **SentinelOS-Setup-*.exe** below and run it. It also monitors Macs and Linux computers.

[Code signing policy](https://github.com/user-741/SentinelOS/blob/main/CODE_SIGNING.md)

**What's new in 0.8.1**
- **Reach PCs on any network:** with your own free SentinelOS Relay, Windows PCs check in, run commands and take remote control from home, a hotel or 4G, with nothing to install. The relay only carries encrypted traffic. Set it up in Settings > Device connections.
- **Remote Desktop through SentinelOS:** Windows Remote Desktop to Pro PCs works on any network too, with nothing opened on the PC.

**What's new in 0.7.6**
- **Commands start in seconds:** PCs no longer wait for their next check-in to pick up commands, scripts and remote control. Agents update themselves.
- Dependency security updates.

**Fixed in 0.7.5**
- Installing the agent on a new PC works again, Copy buttons copy, and remote control connects.

**What's new in 0.7.4**
- **Built-in remote control:** see and control any Windows PC's screen inside SentinelOS, Home included, with nothing to install. The person at the PC always sees who is viewing and can stop sharing.
- Updating no longer stops with "Error opening file for writing".

**What's new in 0.7.3**
- **Signed agent code:** agents only run updates and scripts signed with the SentinelOS release key, which never sits on a console. Even someone who takes over a console can't make them run anything else.
- **Two-step sign-in for everyone:** administrators can make it compulsory (Settings > Console users).

**What's new in 0.7.2**
- **Agent protection:** people on a PC can't stop or remove the SentinelOS agent, even as administrators, without the PC's removal code. Attempts are undone and you get an alert.

**Fixed in 0.7.1** (found by testing on a real Windows 11 Home PC)
- Isolating a PC now really blocks its internet access, and says so if another firewall gets in the way.
- Website blocking now works in Chrome, Edge, Brave and Firefox.
- Remote Desktop commands aren't offered for Windows Home, and errors from scripts are short and readable.
- Activity and the audit log are readable, and the app shows its real version number.

**What's new in 0.7.0**
- A new look: light by default, dark when Windows is dark, and a proper SentinelOS icon for the app, taskbar, tray and installer.
- The overview starts with what needs you today, most urgent first, with a link to fix each one.

**What's new in 0.6.0**
- **Staff portal:** staff raise and follow their own tickets on your network, from an invite link or a "Get IT help" desktop shortcut.
- **Email to ticket:** emails to your helpdesk mailbox become tickets, and replies go on the right ticket. People get an email when their ticket is created, answered and resolved.
- **Ticket deadlines (SLAs):** time to first reply and to resolve for each priority, in your working hours, with an Overdue view and warnings.
- **Microsoft 365:** check why someone can't sign in to Microsoft 365, unblock them or sign them out everywhere.
- **Outside the office:** reach PCs over your own VPN (Tailscale, NetBird, ZeroTier, WireGuard). Remote desktop picks the right address.
- **Protection:** cut an infected PC off the network, turn on safe-browsing DNS, block websites, and block apps (audit first).
- **Reports:** build, save and share your own reports and download them as CSV.
- **AI assistant (optional):** explain alerts, summarise PCs and draft ticket replies with a free model on your own computer (Ollama). Nothing goes to an AI company.
- **Mac and Linux:** add Macs and Linux computers with one Terminal command.
- The isolation, blocking, shortcut and VPN parts haven't been tried on a real Windows PC yet. Test them on one PC before using them widely.

**Fixed in 0.5.1**
- Buttons that save something no longer leave the old data on screen. Acknowledging alerts, changing tickets, deactivating employees and the rest now update the page straight away, and stay busy until they have.
- Copy buttons work in the desktop app and say "Copied". Downloads no longer get cancelled.
- Ticket and role drop-downs keep your choice while saving. Editing an employee keeps their Windows sign-in name.

**What's new in 0.5.0**
- **Troubleshoot:** a tab on every PC with fixes for websites not loading, no internet, stuck printing, broken Windows Update, a wrong clock, damaged system files and a full disk. Each fix checks before and after, so you can see it worked.
- **Security Centre:** works with Microsoft Defender. Threats it couldn't deal with, protection or the firewall turned off, unexpected administrators, and unapproved remote access tools like AnyDesk, all on one page. Scan or update Defender on many PCs at once.
- **Active Directory:** find out why someone can't sign in, in plain words, and unlock, enable or disable the account. SentinelOS never handles passwords or domain credentials.
- **Employee pages:** each person's PCs, tickets, alerts, recent changes and Windows account together.
- **API:** read-only access to devices, alerts, tickets, changes, updates, software and employees with tokens from Settings.
- **Agent recovery:** a watchdog task repairs the agent if it's turned off, deleted or stuck, and each PC shows the agent's health.
- Automatic backups every 6 hours, a password reset for administrators from the Help menu, automations that open a ticket, a restore point before Windows updates install, and an in-app notice when a new version is out.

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

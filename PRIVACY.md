# Privacy

SentinelOS is software you run yourself. There is no SentinelOS cloud service, no account with us, no telemetry, no analytics, no ads and no bundled software. Nothing is sent to the people who make SentinelOS.

## Where data is kept

Everything SentinelOS collects is stored in the database on the computer (or server) that runs the console:

- Desktop app: `%APPDATA%\SentinelOS\data`, with automatic backups in `%APPDATA%\SentinelOS\backups`.
- Server install: the PostgreSQL database you configure.

Uninstalling the desktop app keeps your data folder. Delete it yourself if you want the data gone.

## The only outside connections

| Connection | When | What is sent |
|---|---|---|
| GitHub (`api.github.com`) | At most every 6 hours, to see if a newer version exists | A normal web request with no information about you or your PCs. Turn it off in Settings, About, or set `SENTINEL_UPDATE_CHECK=0`. |
| Email, Teams, Slack, Discord or webhooks | Only if you set up notifications | The alert, the PC's name and what changed on it, sent to the addresses you chose. |
| Software you deploy | Only when you install an app | The PC downloads it from winget or from the https link you entered. |
| Your helpdesk mailbox and email server | Only if you set up email-to-ticket or requester emails | SentinelOS reads new emails in the mailbox you chose (and marks them read), and sends ticket updates to the person who raised the ticket. |
| Microsoft 365 (Microsoft Graph) | Only if you connect Microsoft 365, and only when a technician checks or changes an account | The account's email address, and the action (check, unblock, block, sign out everywhere). Microsoft returns the account's status, last sign-in, sign-in methods and licences, which are shown but not stored. |
| Ollama (AI assistant) | Only if you turn the assistant on, and only when someone clicks Explain, Summarise or Draft | The alert, PC or ticket details shown on that page, sent to the Ollama address you set. Ollama runs on your own computer or server; SentinelOS warns you if the address isn't on your network. |
| Your SentinelOS Relay | Only if you set one up (Settings, Device connections) | Your console and PCs that are away from your network connect to your own relay on Cloudflare. It only passes encrypted bytes: PCs check your console's certificate inside it, so Cloudflare and the relay can see that a PC connected, its IP address and how much data went through, but not what was sent. Nothing is stored. |
| Safe-browsing DNS | Only on PCs where you turn it on | The PC asks Cloudflare's 1.1.1.2 or 1.1.1.3 DNS service for website addresses, like any DNS server. |

## What the agent collects from each PC

Every minute: CPU, memory and disk use, network throughput, the number of running processes, and the agent's own health (how long its run took, recent errors, repairs it made).

Every hour, and when you ask for a refresh:

- Computer facts: name, Windows version, manufacturer, model, serial number, processor, memory and disk size, IP and MAC address, uptime.
- Installed applications (name, version, publisher, install date), Windows services, and running processes (name, CPU and memory use).
- Network adapters and their settings.
- Up to 25 recent failed sign-ins and account lockouts from the Security event log (these include the account name and the device the attempt came from), and up to 25 recent system errors.
- IPv4 addresses and adapter names, and the PC's name on a VPN (Tailscale) if it has one, so you can reach it outside the office.
- Security status: Microsoft Defender settings and threats it found in the last 30 days (threat name, when, what it did, and the affected file path), firewall, BitLocker, pending restarts and recent updates, Remote Desktop settings, members of the local Administrators group, and whether the PC is joined to a domain.

Mac and Linux computers report the same kind of facts, metrics, installed software, services and processes, and on Linux up to 50 system errors from the last hour. They don't report security checks yet.

The staff portal stores each staff member's name, email address, a hashed password and the tickets and replies they write. Tickets that came in by email keep the sender's address, the subject and the text of the email. A short record of each email received (sender, subject, what was done with it) is kept for 90 days so the same email isn't added twice.

When a technician runs an approved command, its output is stored with the command. For example, checking an Active Directory account stores what the domain controller reports about that account: whether it's enabled, locked or expired, when the password was last set, the number of recent wrong passwords and the account's groups.

## What SentinelOS never collects

- Passwords, of anyone. Active Directory commands can require a new password at next sign-in, but SentinelOS never sees, sets or stores one.
- Keystrokes, screenshots or screen recordings. Remote Desktop uses Windows' own Remote Desktop, directly between the technician's PC and the user's, and SentinelOS records only who connected and why.
- Browsing history, website visits, search terms, emails, messages or the contents of files.
- Location.

## Who can see it

People you give an account in SentinelOS, according to their role (Administrator, Technician or Viewer). Staff with a portal account see only their own tickets and the replies to them, never internal notes or anything about PCs. Every sign-in, change and command is in the audit log. API tokens can read what their owner can read, and nothing more.

## Telling your users

If you monitor computers other people use, tell them. Laws on workplace monitoring differ by country and state. This document is a good starting point for that notice.

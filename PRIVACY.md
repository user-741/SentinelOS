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

## What the agent collects from each PC

Every minute: CPU, memory and disk use, network throughput, the number of running processes, and the agent's own health (how long its run took, recent errors, repairs it made).

Every hour, and when you ask for a refresh:

- Computer facts: name, Windows version, manufacturer, model, serial number, processor, memory and disk size, IP and MAC address, uptime.
- Installed applications (name, version, publisher, install date), Windows services, and running processes (name, CPU and memory use).
- Network adapters and their settings.
- Up to 25 recent failed sign-ins and account lockouts from the Security event log (these include the account name and the device the attempt came from), and up to 25 recent system errors.
- Security status: Microsoft Defender settings and threats it found in the last 30 days (threat name, when, what it did, and the affected file path), firewall, BitLocker, pending restarts and recent updates, Remote Desktop settings, members of the local Administrators group, and whether the PC is joined to a domain.

When a technician runs an approved command, its output is stored with the command. For example, checking an Active Directory account stores what the domain controller reports about that account: whether it's enabled, locked or expired, when the password was last set, the number of recent wrong passwords and the account's groups.

## What SentinelOS never collects

- Passwords, of anyone. Active Directory commands can require a new password at next sign-in, but SentinelOS never sees, sets or stores one.
- Keystrokes, screenshots or screen recordings. Remote Desktop uses Windows' own Remote Desktop, directly between the technician's PC and the user's, and SentinelOS records only who connected and why.
- Browsing history, website visits, search terms, emails, messages or the contents of files.
- Location.

## Who can see it

People you give an account in SentinelOS, according to their role (Administrator, Technician or Viewer). Every sign-in, change and command is in the audit log. API tokens can read what their owner can read, and nothing more.

## Telling your users

If you monitor computers other people use, tell them. Laws on workplace monitoring differ by country and state. This document is a good starting point for that notice.

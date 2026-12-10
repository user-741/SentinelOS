# QA report: SentinelOS 0.5.1

Date: 9 December 2026. Tested on Linux, using the same code as the Windows build, plus the earlier Windows start-up fixes confirmed from the Windows logs.

## What was tested and how

| Test | Result |
|---|---|
| Unit tests (`npm test`) | 161 passed, including RFC 6238 test vectors for two-step codes, safety rules for every approved command, the Security Centre rules and the account explanations |
| End-to-end agent suite (`tests/e2e/agent-e2e.mjs`) against the running desktop app, including the change timeline | **60 / 60 passed** |
| End-to-end two-step sign-in suite (`tests/e2e/two-step-e2e.mjs`) | **25 / 25 passed** |
| End-to-end suite for updates, deployment, automation, notifications and Remote Desktop (`tests/e2e/features-e2e.mjs`), with a real local SMTP server and webhook receiver | **60 / 60 passed** |
| End-to-end suite for 0.5 (`tests/e2e/v5-e2e.mjs`): Security Centre, agent health, Troubleshoot, Active Directory, employee pages, automations that open tickets, the API and the host check | **55 / 55 passed** |
| Upgrade of a 0.4 database to 0.5 (migration, data kept) | Passed |
| Upgrade of a 0.3 database to 0.4 (migration, data kept) | Passed |
| Upgrade of a 0.2 database to 0.3 (two migrations, data kept) | Passed |
| Upgrade of an existing 0.1 database to 0.2 (migration, account kept) | Passed |
| "Stopped checking in" alert for a silent device | Raised within the 60-second sweep |
| Every page and all 12 device tabs, desktop (1440 px) and phone (390 px) | Loaded; no browser console errors except the intentional 404 test |
| Keyboard: first Tab stop is "Skip to main content", then navigation | Passed |
| Automated accessibility scan (axe-core, WCAG 2.1 AA) of 42 screens: every page including Security, Directory, an employee page and the API guide, the device Overview, Security and Troubleshoot tabs, the Add device, automation and Remote Desktop dialogs, two-step setup, and both sign-in steps | **0 issues** after fixes |
| Tablet widths (768 and 1024 px), every page and device tab | No horizontal overflow |
| Type check, ESLint, production build | Clean |

### Load test: 1,000 agents

1,000 simulated agents, each from its own IP address, against the desktop app on a 2-core test machine. The load generator ran on the same machine.

| Step | Requests | Failures | Median | 95th percentile |
|---|---|---|---|---|
| Enrol 1,000 agents | 1,000 | 0 | 0.5 s | 1.0 s |
| First check-in with full inventory (150 apps, 250 services, 40 processes each) | 1,000 | 0 | 4.3 s | 5.0 s |
| Normal check-ins, 3 rounds | 3,000 | 0 | 0.6 s | 3.4 s |
| 50 technicians browsing during check-ins | 300 | 0 | 3.2 s | 8.7 s |

**Rerun for 0.3.0** (the database already held the first 1,000 test PCs, so 2,001 in total), adding a second full report from every PC with 14 changes each (apps updated, installed and removed, services changed, firewall turned off):

| Step | Requests | Failures | Median | 95th percentile |
|---|---|---|---|---|
| Second full report with changes (about 17,000 changes recorded) | 1,000 | 0 | 4.3 s | 4.8 s |
| Normal check-ins, 3 rounds | 3,000 | 0 | 0.5 to 0.8 s | 4.0 to 5.1 s |
| 50 technicians browsing during check-ins | 200 | 0 | 6.1 to 6.6 s | 9.7 to 11.2 s |

Comparing changes adds about 0.1 s to a full report. With no other load, every page loads in 20 to 420 ms with 2,001 PCs.

Check-in throughput was about 85 per second. 1,000 PCs reporting once a minute need about 17 per second.

With no other load, each page loads in 15 to 310 ms with 1,000 devices. The slow page times under load come from the test machine's 2 cores being shared by the load generator, the app and the database.

**Problems the accessibility scan found, now fixed:** two unlabelled filter boxes on Audit Logs, red text below the contrast minimum, a link marked only by colour, greyed-out Previous and Next buttons that still worked from the keyboard, and wide tables that couldn't be scrolled with the keyboard.

**Problems the load test found, now fixed:**
1. 21 of 1,000 full-inventory check-ins failed because the database connection pool (10) ran out. Fixed with a larger pool (30), more allowed database connections (100), and a longer wait for inventory transactions.
2. Alert evaluation made too many queries per check-in. It now does 3 reads and writes only on change, which doubled throughput.
3. Enrolment was limited to 20 per 15 minutes per IP address, which would block a company enrolling PCs from behind one router. Raised to 300. The 192-bit one-time codes are the real protection.

## Fixed in 0.5.1: buttons that seemed not to work

Reported from use: some buttons didn't work or were slow, for example Copy. Measured in the desktop app by clicking the real buttons and timing how long until the change was on screen:

| Check | Before | After |
|---|---|---|
| Acknowledge an alert (Alerts page, 4,400 open alerts) | Page never updated on its own (still old after 15 s and longer) | Updated in about 0.3 s |
| Deactivate an employee, 20 tries | Stuck with the old data in 5 of 12 tries | 0 of 20 |
| Change a ticket's status, 15 tries | Drop-down jumped back to the old value until the page reloaded | Shows the new value at once; 0 of 15 stuck |
| Overview Refresh button, 15 tries | No sign it was working | Spins while refreshing; 0 of 15 stuck |
| Copy (API token) | Copied, but the button never changed, so it looked broken | Says "Copied"; clipboard checked |

Causes: the console gzip-compressed page updates, which broke streamed updates on larger pages; Next.js 15.5 also sometimes stopped applying a streamed update part-way (the same response read in one piece always worked, so page updates are now read in one piece); and about 20 buttons re-enabled themselves before the page had reloaded. The desktop app also refused the clipboard permission, and downloads revoked their link straight after starting. Also found and fixed: editing an employee cleared their Windows sign-in name.

After the fixes: 161 unit tests, all four end-to-end suites (200 checks) and the 42-screen accessibility scan pass.

## New in 0.5.0: what was tested

- **Security Centre:** a PC reporting a Defender threat that's still there, real-time protection off, AnyDesk installed and an unhealthy agent opens exactly the four new alerts; a threat Defender already quarantined is left out; the Security page shows the PC, threat and tool; approving AnyDesk needs an administrator on the console's own page and clears the alert; bulk Defender scans ask for confirmation and then queue.
- **Agent health:** the watchdog's repair, error count and the unexpected local administrator show on the PC's page. The rules compare versions as numbers (a bug that would have treated 0.10 as older than 0.5 was found and fixed while writing the tests).
- **Automation:** an alert automation that opens a ticket did so within 30 seconds of a Defender threat, with the scan queued.
- **Troubleshoot:** the DNS fix reaches the PC as its approved script, and the result's before and after table appears on the tab.
- **Active Directory:** a sign-in name with shell characters is refused; the account check script never touches a password; a locked-out account is explained as "can't sign in: the account is locked out", with the device the wrong passwords came from.
- **Employee pages:** a person's PC, ticket, open alerts and Windows account appear together; an invalid sign-in name is refused.
- **API:** the token is shown once and never listed again; devices (paged across 2,500 PCs), one device with agent health, paging cursors, and every resource answer; bad filters get a clear 422; missing, made-up and revoked tokens get 401; unknown resources 404; the API refuses writes and isn't reachable through the agent port.
- **Host check:** a request addressed to another host name gets 421, while 127.0.0.1 works.

**Problems found and fixed this round:** the new API asked the database for a relation by the wrong name (`employee` instead of `owner`), which the type checker didn't catch but the end-to-end suite did; automations couldn't be set up for the four new alert types; the red "Disable account" button was below the contrast minimum (every red button now uses a darker red, 5.4 to 1).

**Load test rerun (500 PCs, database already holding about 2,500):** 0 failed requests across 3,100 requests. Check-ins ran at 34 to 39 per second (1,000 PCs need about 17). Technician pages took 13 to 15 seconds for the slowest 5% while the 2-core test machine was fully loaded, up from about 10 seconds in 0.4; the extra security checks on each full report account for some of that.

## New in 0.4.0: what was tested

- **Windows updates:** a check runs as a background job; a scan in PowerShell's output shape (byte-order mark, single item instead of a list) is stored; the Updates page and the PC's Security tab list it; installing needs confirmation, sends the chosen scope and restart setting, removes installed updates from the list, asks the PC for a fresh inventory and queues a new check.
- **Background jobs:** long commands are flagged as background, only one runs at a time per PC, and the next is handed out once the first reports back; queued commands expire after 24 hours and ones that never report back time out.
- **Software deployment:** bad winget IDs and bad SHA-256 values are refused; deploying needs confirmation; each PC gets the right command; one PC failing shows the reason on the deployment page while the other succeeds; MSI links containing & reach the PC unchanged.
- **Automation:** unapproved commands and misuse of "the service that stopped" are refused; a scheduled automation works out its next run; Run now queues it; a stopped Defender service opens an alert and the alert automation queues a restart of exactly that service within 30 seconds; the waiting time stops it running again on the same PC.
- **Notifications:** test messages arrive by email (real SMTP), Slack and Teams (Adaptive Card); a new alert arrives within a minute including what changed beforehand; a cleared alert is announced where asked; a critical-only channel gets no warnings; webhook secrets are hidden in Settings.
- **Remote Desktop:** refused on Windows Home (with the Quick Assist suggestion) and while it's off; turning it on needs confirmation; Connect needs a reason, returns a .rdp file for the PC's address, and is recorded in the PC's activity; the change timeline records Remote Desktop being turned on.

**Problems found and fixed this round:** Slack and Discord messages didn't include the alert's title; CSV exports silently stopped at 200,000 rows (software, changes) and 500,000 (audit), so they now stream every row; under load, check-ins failed while waiting to start a database transaction (64 of 2,000 in a 500-PC test), so the three check-in writes no longer share one; the Updates page was 5.4 MB for 2,001 PCs, so it's now paged with search; form labels sat beside drop-downs; the Updates page overflowed at tablet width; two descriptions overstated what a command does.

**Load test rerun (500 PCs, database already holding about 2,500):** 0 failed requests across 3,000 requests, with alert channels and automations switched on. Check-ins ran at 39 to 47 per second (1,000 PCs need about 17). Technician pages took about 10 seconds for the slowest 5% while the 2-core test machine was fully loaded; with no load they take 15 to 700 ms.

## What changed? (new in 0.3.0)

How it differs: mainstream RMM tools keep activity logs, and some can be set up to detect software installs (Datto RMM's documentation describes doing it with an event-log monitor and a script). SentinelOS does this by default for every PC, with no setup, and puts the changes from the 24 hours before each alert right under the alert, marking at most three as "Likely related" (a change to the exact service or app that's alerting, or the most relevant kind of change within 6 hours). We didn't find this built into the tools we looked at, but we haven't tested every competitor hands-on.

Tested: installs, updates, downgrades (numeric version comparison) and removals; services added, removed and startup type changed; Windows build changes; Windows update KB numbers; antivirus, real-time protection, firewall and BitLocker on/off; memory, disk and IP address changes; no false changes on a first report, an unchanged report, an empty report (the agent couldn't read the list) or a value going missing; ranking and the "Likely related" cap; the Changes tab, category filter, the 24-hour window link from an alert, tickets including the list, and the CSV export.

Limits: software and services are compared once an hour (when the full inventory arrives), so the time shown is when SentinelOS noticed, up to an hour after the change. Running or stopped services aren't recorded as changes, because alerts already cover them.

## Not yet verified

- **The PowerShell agent and every command on real Windows.** The test environment can't run Windows PowerShell, so the agent, the watchdog, the Troubleshoot fixes, the Defender and Active Directory commands, Windows Update, winget, MSI, disk clean-up and Remote Desktop scripts were checked by tests and read line by line against PowerShell 5.1. Earlier reviews this way found and fixed real bugs (the execution policy blocking enrolment, quoting in the scheduled task, errors stopping scripts before they could report, winget's error output being treated as fatal).
- **The installer on Windows.** Built and checked file by file, not yet installed and run on Windows by us.
- **Active Directory against a real domain.** The account check uses the standard ActiveDirectory module (Get-ADUser, Unlock-ADAccount, Enable-ADAccount, Disable-ADAccount, Set-ADUser). Its output handling is tested, but it hasn't run against a domain controller.
- **winget as SYSTEM.** Some Windows builds don't allow it; installs then fail with a clear message and MSI packages still work.
- **Two-step sign-in with a real phone.** The codes pass the official RFC 6238 test values, but nobody has scanned the QR code with an authenticator app yet.
- **A screen reader.** The automated scan is clean, but nobody has tried NVDA or Narrator.

## Not built yet

- **Remote screen in the browser and remote access outside your network.** Remote Desktop works over your network or VPN; reaching PCs elsewhere needs a relay server on the internet.
- **Microsoft Entra ID (Azure AD) and Microsoft 365.** Active Directory is supported on-premises only. Entra needs an app registration with Microsoft Graph.
- **Password resets, creating users in bulk, and onboarding and offboarding workflows.** SentinelOS can require a new password at next sign-in, but deliberately doesn't set passwords.
- **Blocking apps and websites, and isolating a PC from the network.** The Security Centre reports and scans; it doesn't block. These need AppLocker or WDAC policies and Defender for Endpoint, which are planned with an audit-only mode first.
- **A custom report builder, SLA tracking for tickets, a self-service portal for staff, and an AI assistant.** The API covers reporting needs in the meantime.
- **Code signing.** The installer can be signed (set SIGN_PFX), but needs a code-signing certificate, which costs money. Until then Windows SmartScreen shows a warning.
- **Agents for macOS and Linux.**

## Design and quality checklist

Each item is marked Done, Partly (with the reason) or Not done.

**1. Visual identity:** Done: one palette and design tokens (`globals.css`, `tailwind.config.ts`); Done: one font family (system UI); Done: consistent radius, spacing, button heights and icon sizes (Lucide, 16 px). Partly: Body text is 14 px rather than 16 px, a deliberate choice for dense data tables, as in Intune and NinjaOne. Browser zoom works.

**2. AI-generated design clichés:** Done: no gradients, glows, floating shapes, emoji icons, fake badges or decorative numbering. Done: Removed the frosted-glass blur from the top bar and the constantly pulsing "Live" dot in this release.

**3. Layout:** Done: consistent page width (1,300 to 1,500 px) and grid; Done: long tables scroll inside their card; Done: phone overflow on Devices fixed.

**4. Written content:** Done: plain language and specific headings; Done: no invented data: demo mode and all simulated data were removed; Done: status, priority and role labels capitalised consistently; Done: error messages explain what to do ("Ask an administrator...", "Create a new one with Add device").

**5. Colour and contrast:** Done: semantic colours (green, amber, red, blue) used consistently; Done: every status also has a text label or icon. Partly: Dark theme only.

**6. Icons and imagery:** Done: one icon library; Done: README screenshots are genuine screens from a fresh install, with no sample data.

**7. Navigation:** Done: every sidebar item leads to a working page; the greyed-out placeholder items were removed. Done: Active page highlighted; Done: phone navigation; Done: 404 page; Done: permissions enforced on the server.

**8. Interactions:** Done: every button, filter, sort, pagination link, dialog, confirmation, copy and download button was exercised by the end-to-end suite or the walkthrough.

**9. States:** Done: loading skeletons, empty states with next steps, error states with retry; Done: buttons disabled while working; Done: expired sessions return you to sign-in with a message; Done: network failure shows "Could not reach the server".

**10. Data quality:** Done: every number comes from the database; Done: "last updated" and Live, Stale and Offline states shown; Done: CSV exports.

**11. Security:** see the Security section of the README. Done: Access tested with Administrator, Technician and Viewer accounts in 0.1 and kept in 0.2.

**12. Responsive:** Done: tested at 1440 px and 390 px; tables scroll horizontally inside their card on small screens. Done: tablet widths (768 and 1024 px) tested.

**13. Accessibility:** Done: skip link, visible focus outlines, labelled form fields, dialogs that manage focus (Radix), reduced-motion support. Done: automated WCAG 2.1 AA scan of 42 screens, 0 issues. Partly: not yet tried with a real screen reader such as NVDA.

**14. Animation:** Done: only loading spinners; respects reduced-motion settings.

**15. Performance:** Done: production build clean; Done: server logs reviewed under load; Done: database retention jobs (90 days of metrics, 7 days of heartbeats).

**16. Testing:** see above.

**17. Engineering:** Done: migrations for every schema change, including the upgrade path; Done: documentation updated; Done: previous features re-tested after changes; Done: remaining gaps listed above.

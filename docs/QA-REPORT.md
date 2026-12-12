# QA report: SentinelOS 0.8.1

Date: 13 December 2026. Adds the SentinelOS Relay and Remote Desktop through SentinelOS.

| Test | Result |
|---|---|
| Unit tests, including the tunnel and Remote Desktop code compiling as C# 5 and the tunnel staying the same in the agent and both helpers | **248 passed**, 6 skipped |
| Relay end to end (32 checks) against the desktop app and a local relay: console connects within seconds, check-in, command delivery (45 ms), signed update download, command collection and remote control (screen byte for byte, mouse) all through the relay; console pages not reachable through it; a wrong certificate refused inside it; another computer can't take over the console's relay address; Remote Desktop through the relay to a stand-in Remote Desktop service (600 KB both ways, one connection per session, pass works once, session ends on the PC when closed); turning it off | **32 / 32 passed** |
| The Windows agent's own tunnel code (compiled with mono) through the relay: check-in, waiting for commands, remote control, refusing a wrong certificate | Passed |
| All 13 end-to-end suites | **471 checks passed**, no failures |
| Accessibility scan of 16 console screens, and the Remote access window | **0 issues** |

The agent's PowerShell part has not run on a real Windows PC yet, and the relay has run locally but not on Cloudflare yet. Both will be checked with the test laptop once the relay is deployed.

---

# QA report: SentinelOS 0.7.6

Date: 11 December 2026. Commands start within seconds, dependency security updates.

| Test | Result |
|---|---|
| Unit tests | **242 passed**, 6 skipped |
| Waiting agent told about a new command (console side) | Heard within about 1 second; an idle wait ends on time |
| Real Mac and Linux agent: a script queued while it listens | Finished in about 1.6 seconds (was up to a minute) |
| All 12 end-to-end suites | **439 checks passed**, no failures |
| Console server left running after the app is killed | Now stops itself within about 3 seconds (before, it kept running and used about half a processor core) |
| npm audit, packages shipped in the app | **0 vulnerabilities** (glob, used only by the build tools, remains) |

The Windows agent's listening loop has not yet run on a real Windows PC. It will be checked on the Windows 11 Home test laptop.

---

# QA report: SentinelOS 0.7.4

Date: 11 December 2026. Adds built-in remote control.

| Test | Result |
|---|---|
| Unit tests, including the session passes and compiling the PC-side helper as C# 5 (the version Windows PowerShell 5.1 uses) | **236 passed**, 6 skipped |
| Remote control end to end through the real relay (25 checks): reason required, one session per PC, not runnable by hand, viewer refused from other websites and with forged or reused passes, PC pass refused on the viewer side, screen delivered byte for byte, mouse and keyboard delivered, binary and oversized input dropped, ending it disconnects both sides, passes single-use | **25 / 25 passed** |
| All 12 end-to-end suites | **435 checks passed**, no failures |
| Accessibility scan of 16 console screens | **0 issues** |

The PC side (screen capture, mouse and keyboard, the banner) is C# compiled on the PC and has not yet run on a real Windows PC. It will be checked on the Windows 11 Home test laptop.

---

# QA report: SentinelOS 0.7.3

Date: 11 December 2026. Adds signed agent code and compulsory two-step sign-in.

| Test | Result |
|---|---|
| Unit tests, including the signature checks (every agent file signed, the list of approved scripts current, a changed file or another key's signature caught, Windows and Unix line endings giving the same result) | **229 passed**, 6 skipped |
| All 11 end-to-end suites | **410 checks passed**, no failures |
| Real Mac and Linux agent (installed on Ubuntu): keeps the signed list of approved scripts, refuses a script not in it, notices a list changed on the PC, updates itself only with a signed update, refuses an update changed on the console and raises an alert, runs nothing unsigned | Passed |
| Compulsory two-step sign-in: refused for an administrator without it, pages and API closed until it's set up with nothing from the console in the reply, API tokens refused, can't be turned off while compulsory | **18 / 18 passed** |
| Accessibility scan of 16 console screens | **0 issues** |
| npm audit (installed app) | Only the known build-tool and developer-tool advisories listed in SECURITY.md |

Found and fixed while testing: when two-step sign-in was compulsory, the redirect reply for a console page still carried that page's data, because Next.js renders the page alongside the layout. Someone who hasn't set it up now counts as not signed in everywhere except the setup page. Also, a device page's tab title looked up the device before checking who was signed in.

The Windows agent's signature checks (PowerShell, .NET RSACng) will be confirmed on the Windows 11 Home test laptop once 0.7.3 is installed.

---

# QA report: SentinelOS 0.7.2

Date: 11 December 2026. Adds agent protection.

| Test | Result |
|---|---|
| Unit tests | **227 passed**, 6 skipped |
| All ten end-to-end suites, including the new agent protection suite (22 checks: lock setting and removal-code hash at check-in, the code shown to administrators and recorded, tamper reports raising an alert that stays open, turning protection off, Linux agents not asked to lock, the install-command check before a reinstall, removal on the PC with the code) | **384 checks passed**, no failures |
| Accessibility scan of 16 console screens | **0 issues** |
| Type check, ESLint, production build | Clean |

The agent's locking (folder permissions, task permissions, putting changes back) is PowerShell that only runs on Windows. It has not yet run on a real PC. It will be checked on the Windows 11 Home test laptop once 0.7.2 is installed: as an administrator, try to delete the agent folder, disable or delete its tasks, and run uninstall.ps1 with a wrong and then the right code.

---

# QA report: SentinelOS 0.7.1

Date: 11 December 2026. First test on a real Windows PC: a second laptop (Windows 11 Home, HP Laptop 15) enrolled in the 0.7.0 desktop app over the local network.

## On the real PC

| Check | Result |
|---|---|
| Enrolment, check-ins, metrics, agent self-update (0.4.0 to 0.6.0) | Worked |
| Security checks (Defender, definitions, firewall pass; BitLocker and updates fail as expected on Home) | Correct |
| Only Windows scripts offered; "Get computer information" round trip | Worked; start time was unreadable (fixed) |
| Website blocking | Hosts file and DNS correct, but browsers with secure DNS still opened the site (fixed) |
| Isolation | Console stayed reachable and release worked, but the PC could still reach the internet (fixed, see below) |
| Remote desktop panel | Correctly explains Home and suggests Quick Assist; the Turn on command was still offered (now hidden) |
| Audit trail | Complete; actions and details were shown as raw codes (fixed) |

The new isolation and website blocking scripts have not yet been run on the real PC. They will be checked again after 0.7.1 is installed.

## Automated

| Test | Result |
|---|---|
| Unit tests | **222 passed**, 6 skipped |
| All nine end-to-end suites | **362 checks passed**, no failures |
| Accessibility scan of the sign-in screen after the contrast fix | **0 issues** |
| Type check, ESLint, production build | Clean |

---

# QA report: SentinelOS 0.7.0

Date: 11 December 2026. 0.7.0 changes the design, not the behaviour, and the agents are unchanged.

| Test | Result |
|---|---|
| Unit tests | **217 passed**, 6 skipped |
| All nine end-to-end suites (agent, two-step, features, 0.5, helpdesk with local email, Microsoft 365, AI, 0.6, Mac and Linux agent) | **362 checks passed**, no failures |
| Accessibility scan (axe-core, WCAG 2.1 AA) of 16 console screens in the light and dark themes, sign-in, and three portal screens | **0 issues** after two contrast fixes |
| Type check, ESLint, production build | Clean |

---

# QA report: SentinelOS 0.6.0

Date: 10 December 2026. Tested on Linux, using the same code as the Windows build. The PowerShell parts of 0.6 (isolation, safe DNS, website and app blocking, the portal shortcut, VPN addresses) have not run on a real Windows PC yet; see "Not yet tested on Windows" below.

## 0.6.0 results

| Test | Result |
|---|---|
| Unit tests (`npm test`) | **217 passed**, 6 skipped (database integration tests that need a separate database) |
| Earlier end-to-end suites (agent, two-step, features, 0.5) | **60, 25, 60 and 55 passed**, no failures |
| Helpdesk suite (`helpdesk-e2e.mjs`): staff invite and sign-in, portal port isolation, staff seeing only their own tickets, replies vs internal notes, SLAs and pausing, requester emails through a local SMTP server, email-to-ticket through a local IMAP server (Dovecot), the "Get IT help" setting | **65 / 65 passed** |
| Microsoft 365 suite (`m365-e2e.mjs`) against a fake Microsoft Graph server: setup errors in plain words, account checks, unblock, sign out everywhere, administrator-only block, synced accounts sent to AD | **23 / 23 passed** |
| 0.6 suite (`v6-e2e.mjs`): VPN addresses and Connect over, refusing addresses the PC didn't report, isolate and release, protection actions with unsafe input refused, reports (run, group, save, CSV export with formula protection, delete) | **29 / 29 passed** |
| AI assistant suite (`ai-e2e.mjs`) against a fake Ollama server: off by default, clear errors for a wrong address or missing model, ticket drafts, PC summaries, alert explanations, audit log, signed-out requests refused | **22 / 22 passed** |
| Mac and Linux agent suite (`linux-agent-e2e.mjs`), installing the real agent on Ubuntu 24.04 as root: pinned download, a different key refused, private files, check-in, software and processes, scripts with parameters, unsafe parameters and Windows or Mac scripts refused, self-update, removal uninstalling the agent | **23 / 23 passed** |
| Upgrade of the 0.5 test database to 0.6 (two migrations, data kept) | Passed |
| Accessibility scan (axe-core, WCAG 2.1 AA) of the new and changed screens: Reports, Security, Settings, a device, its Commands tab, a ticket, the Overdue view, Directory, Audit, the portal sign-in, portal home and a portal ticket | **0 issues** after one fix (the report preview can now be scrolled with the keyboard) |
| Type check, ESLint, production build | Clean |

### Load test (0.6)

The database already held about 4,100 PCs (600,000 installed-app rows) from earlier tests, on the same 2-core machine.

| Step | Requests | Failures | Median | 95th percentile | Rate |
|---|---|---|---|---|---|
| Enrol 300 agents | 300 | 0 | 0.4 s | 1.0 s | 98 a second |
| Full inventory check-ins | 600 | 0 | 2.3 to 2.5 s | 2.6 to 2.9 s | 20 a second |
| Normal check-ins, 3 rounds, nothing else running | 900 | 0 | 0.26 to 0.29 s | 0.35 s | 170 to 186 a second |
| Normal check-ins while 50 technicians reload pages non-stop | 900 | 0 | 7.7 to 8.0 s | 8.8 to 16 s | 5 to 6 a second |

Check-ins on their own are faster than in 0.5. With 50 people reloading pages as fast as they can, the 2-core machine runs out of CPU, mostly on the Software page searching 600,000 rows (1.2 s per search). That's an extreme test: a team of a few technicians doesn't come close. For more than about 1,000 PCs and a large team, run SentinelOS as a server on a bigger machine.

### Not yet tested on Windows

The new PowerShell needs a real Windows 10 or 11 PC before release: isolate and release (and the automatic undo if the console can't be reached), safe DNS, website blocking, app blocking in audit and enforce mode, the app-block report, the "Get IT help" shortcut and certificate, VPN addresses with Tailscale, and the agent's new version check. The macOS agent has been reviewed but not run on a Mac.

---

# Earlier results: SentinelOS 0.5.1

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

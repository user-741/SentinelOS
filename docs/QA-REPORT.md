# QA report: SentinelOS 0.4.0

Date: 9 December 2026. Tested on Linux, using the same code as the Windows build, plus the earlier Windows start-up fixes confirmed from the Windows logs.

## What was tested and how

| Test | Result |
|---|---|
| Unit tests (`npm test`) | 133 passed, including RFC 6238 test vectors for two-step codes and safety rules for every approved command |
| End-to-end agent suite (`tests/e2e/agent-e2e.mjs`) against the running desktop app, including the change timeline | **60 / 60 passed** |
| End-to-end two-step sign-in suite (`tests/e2e/two-step-e2e.mjs`) | **25 / 25 passed** |
| End-to-end suite for updates, deployment, automation, notifications and Remote Desktop (`tests/e2e/features-e2e.mjs`), with a real local SMTP server and webhook receiver | **60 / 60 passed** |
| Upgrade of a 0.3 database to 0.4 (migration, data kept) | Passed |
| Upgrade of a 0.2 database to 0.3 (two migrations, data kept) | Passed |
| Upgrade of an existing 0.1 database to 0.2 (migration, account kept) | Passed |
| "Stopped checking in" alert for a silent device | Raised within the 60-second sweep |
| Every page and all 12 device tabs, desktop (1440 px) and phone (390 px) | Loaded; no browser console errors except the intentional 404 test |
| Keyboard: first Tab stop is "Skip to main content", then navigation | Passed |
| Automated accessibility scan (axe-core, WCAG 2.1 AA) of 35 screens: every page, all 13 device tabs, the Add device, automation and Remote Desktop dialogs, two-step setup, and both sign-in steps | **0 issues** after fixes |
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

- **The PowerShell agent has not run on Windows yet.** A downloaded PowerShell binary couldn't be run in the test environment, so the scripts were reviewed line by line against Windows PowerShell 5.1 instead. That review found and fixed two real bugs before release: the execution policy blocking the enrolment step, and quoting being mangled when creating the scheduled task. The first install on a real PC is the remaining test.
- **The Windows installer** can't be built in the test environment (Wine crashes) or on GitHub Actions (the account is locked for billing). The app is distributed as a folder until that's resolved.
- **All 0.4 commands on real Windows.** The Windows Update, winget, MSI, disk clean-up and Remote Desktop scripts, and the agent's background jobs, were checked by tests and by reading them against PowerShell 5.1 behaviour (that review found and fixed two bugs: errors stopping scripts before they could report, and winget's error output being treated as fatal). They haven't run on Windows yet.
- **winget as SYSTEM.** The agent runs as SYSTEM, where winget isn't on the path; the script finds it in the App Installer folder. Some Windows builds don't allow this, in which case installs fail with a clear message and MSI packages still work.
- **The installer.** Built and checked for every file, but not yet run on Windows.
- **Two-step sign-in on Windows with a real phone.** The codes follow RFC 6238 and pass its official test values, and the tests use an independent implementation to generate codes, but nobody has scanned the QR code with a real authenticator app yet.

## Not built yet

- **Remote access from outside your network.** Remote Desktop works over your network or VPN. Reaching PCs elsewhere would need a relay server on the internet.
- **Remote screen in the browser** (without the Remote Desktop app), and support for Windows Home beyond suggesting Quick Assist.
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

**13. Accessibility:** Done: skip link, visible focus outlines, labelled form fields, dialogs that manage focus (Radix), reduced-motion support. Done: automated WCAG 2.1 AA scan of 24 screens, 0 issues. Partly: not yet tried with a real screen reader such as NVDA.

**14. Animation:** Done: only loading spinners; respects reduced-motion settings.

**15. Performance:** Done: production build clean; Done: server logs reviewed under load; Done: database retention jobs (90 days of metrics, 7 days of heartbeats).

**16. Testing:** see above.

**17. Engineering:** Done: migrations for every schema change, including the upgrade path; Done: documentation updated; Done: previous features re-tested after changes; Done: remaining gaps listed above.

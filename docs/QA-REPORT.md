# QA report: SentinelOS 0.2.0

Date: 9 December 2026. Tested on Linux, using the same code as the Windows build, plus the earlier Windows start-up fixes confirmed from the Windows logs.

## What was tested and how

| Test | Result |
|---|---|
| Unit tests (`npm test`) | 60 passed |
| End-to-end agent suite (`tests/e2e/agent-e2e.mjs`) against the running desktop app | **49 / 49 passed** |
| Upgrade of an existing 0.1 database to 0.2 (migration, account kept) | Passed |
| "Stopped checking in" alert for a silent device | Raised within the 60-second sweep |
| Every page and all 12 device tabs, desktop (1440 px) and phone (390 px) | Loaded; no browser console errors except the intentional 404 test |
| Keyboard: first Tab stop is "Skip to main content", then navigation | Passed |
| Type check, ESLint, production build | Clean |

### Load test: 1,000 agents

1,000 simulated agents, each from its own IP address, against the desktop app on a 2-core test machine. The load generator ran on the same machine.

| Step | Requests | Failures | Median | 95th percentile |
|---|---|---|---|---|
| Enrol 1,000 agents | 1,000 | 0 | 0.5 s | 1.0 s |
| First check-in with full inventory (150 apps, 250 services, 40 processes each) | 1,000 | 0 | 4.3 s | 5.0 s |
| Normal check-ins, 3 rounds | 3,000 | 0 | 0.6 s | 3.4 s |
| 50 technicians browsing during check-ins | 300 | 0 | 3.2 s | 8.7 s |

Check-in throughput was about 85 per second. 1,000 PCs reporting once a minute need about 17 per second.

With no other load, each page loads in 15 to 310 ms with 1,000 devices. The slow page times under load come from the test machine's 2 cores being shared by the load generator, the app and the database.

**Problems the load test found, now fixed:**
1. 21 of 1,000 full-inventory check-ins failed because the database connection pool (10) ran out. Fixed with a larger pool (30), more allowed database connections (100), and a longer wait for inventory transactions.
2. Alert evaluation made too many queries per check-in. It now does 3 reads and writes only on change, which doubled throughput.
3. Enrolment was limited to 20 per 15 minutes per IP address, which would block a company enrolling PCs from behind one router. Raised to 300. The 192-bit one-time codes are the real protection.

## Not yet verified

- **The PowerShell agent has not run on Windows yet.** A downloaded PowerShell binary couldn't be run in the test environment, so the scripts were reviewed line by line against Windows PowerShell 5.1 instead. That review found and fixed two real bugs before release: the execution policy blocking the enrolment step, and quoting being mangled when creating the scheduled task. The first install on a real PC is the remaining test.
- **The Windows installer** can't be built in the test environment (Wine crashes) or on GitHub Actions (the account is locked for billing). The app is distributed as a folder until that's resolved.
- **Remote desktop (screen sharing)** isn't included. It needs a standard remote-desktop protocol and gateway, which is too big to add safely in one release.

## Design and quality checklist

Status: ✓ done · ~ partly done or deliberately different (reason given) · ✗ not done

**1. Visual identity:** ✓ one palette and design tokens (`globals.css`, `tailwind.config.ts`); ✓ one font family (system UI); ✓ consistent radius, spacing, button heights and icon sizes (Lucide, 16 px). ~ Body text is 14 px rather than 16 px, a deliberate choice for dense data tables, as in Intune and NinjaOne. Browser zoom works.

**2. AI-generated design clichés:** ✓ no gradients, glows, floating shapes, emoji icons, fake badges or decorative numbering. ✓ Removed the frosted-glass blur from the top bar and the constantly pulsing "Live" dot in this release.

**3. Layout:** ✓ consistent page width (1,300 to 1,500 px) and grid; ✓ long tables scroll inside their card; ✓ phone overflow on Devices fixed.

**4. Written content:** ✓ plain language and specific headings; ✓ no invented data: demo mode and all simulated data were removed; ✓ error messages explain what to do ("Ask an administrator…", "Create a new one with Add device").

**5. Colour and contrast:** ✓ semantic colours (green, amber, red, blue) used consistently; ✓ every status also has a text label or icon. ~ Dark theme only.

**6. Icons and imagery:** ✓ one icon library; ✓ README screenshots are genuine screens from a fresh install, with no sample data.

**7. Navigation:** ✓ every sidebar item leads to a working page; the greyed-out placeholder items were removed. ✓ Active page highlighted; ✓ phone navigation; ✓ 404 page; ✓ permissions enforced on the server.

**8. Interactions:** ✓ every button, filter, sort, pagination link, dialog, confirmation, copy and download button was exercised by the end-to-end suite or the walkthrough.

**9. States:** ✓ loading skeletons, empty states with next steps, error states with retry; ✓ buttons disabled while working; ✓ expired sessions return you to sign-in with a message; ✓ network failure shows "Could not reach the server".

**10. Data quality:** ✓ every number comes from the database; ✓ "last updated" and Live, Stale and Offline states shown; ✓ CSV exports.

**11. Security:** see the Security section of the README. ✓ Access tested with Administrator, Technician and Viewer accounts in 0.1 and kept in 0.2.

**12. Responsive:** ✓ tested at 1440 px and 390 px; tables scroll horizontally inside their card on small screens. ~ Tablet widths were not tested separately.

**13. Accessibility:** ✓ skip link, visible focus outlines, labelled form fields, dialogs that manage focus (Radix), reduced-motion support. ~ No full screen-reader audit was done.

**14. Animation:** ✓ only loading spinners; respects reduced-motion settings.

**15. Performance:** ✓ production build clean; ✓ server logs reviewed under load; ✓ database retention jobs (90 days of metrics, 7 days of heartbeats).

**16. Testing:** see above.

**17. Engineering:** ✓ migrations for every schema change, including the upgrade path; ✓ documentation updated; ✓ previous features re-tested after changes; ✓ remaining gaps listed above.

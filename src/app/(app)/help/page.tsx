import Link from "next/link";
import { Card, PageHeader } from "@/components/ui/primitives";
import { THRESHOLDS } from "@/lib/device-status";

export const metadata = { title: "Help" };

const SECTIONS: { title: string; items: { q: string; a: React.ReactNode }[] }[] = [
  {
    title: "Adding and removing computers",
    items: [
      {
        q: "How do I add a computer?",
        a: (
          <>
            Click <strong>Add device</strong> at the top of any page, then <strong>Create install command</strong>. On a Windows computer, open PowerShell as an administrator and paste the command. On a Mac or Linux computer, choose Mac or Linux and paste that command into Terminal. It appears in Devices within a minute. If you can&apos;t paste on Windows, download the installer file instead and run it as administrator.
          </>
        ),
      },
      { q: "Which computers are supported?", a: "Windows 10, Windows 11 and Windows Server 2016 or later, 64-bit, with everything SentinelOS does. Mac (macOS 12 or later) and Linux (with systemd or cron) with health, alerts, software and process lists, and Mac and Linux scripts. Security checks, Remote Desktop, isolation, app blocking and Windows updates are Windows only for now. The agents only use what comes with the system, so there's nothing else to install." },
      {
        q: "What does the agent install?",
        a: (
          <>
            A folder at <code>C:\ProgramData\SentinelOS\Agent</code>, readable only by administrators, and a scheduled task named <strong>SentinelOS Agent</strong> that runs every minute. You can see both in File Explorer and Task Scheduler. On Linux it uses <code>/var/lib/sentinelos</code> and a systemd timer (or cron); on a Mac, <code>/Library/Application Support/SentinelOS</code> and a launchd daemon. It does not hide itself, record the screen or read personal files.
          </>
        ),
      },
      {
        q: "How do I remove a computer?",
        a: (
          <>
            Open the device, then choose <strong>Remove device</strong> under Manage. The agent uninstalls itself the next time it checks in. To remove the agent by hand, run <code>C:\ProgramData\SentinelOS\Agent\uninstall.ps1</code> as administrator, or <code>sudo bash uninstall.sh</code> in the agent folder on Mac and Linux.
          </>
        ),
      },
      { q: "Can I add many computers at once?", a: "Yes. In Add device, choose “Up to 10” or “Up to 50” computers. The same command then works on each of them until it expires." },
    ],
  },
  {
    title: "Understanding what you see",
    items: [
      {
        q: "What do Online, Warning, Critical and Offline mean?",
        a: (
          <>
            <strong>Online</strong>: checking in normally. <strong>Warning</strong>: CPU or memory at {THRESHOLDS.cpu.warn}% or more, or disk {THRESHOLDS.disk.warn}% full. <strong>Critical</strong>: CPU or memory at {THRESHOLDS.cpu.crit}% or more, disk {THRESHOLDS.disk.crit}% full, or a critical alert is open. <strong>Offline</strong>: no check-in for 3 minutes. <strong>Maintenance</strong>: you paused alerts for this device.
          </>
        ),
      },
      { q: "What is the health score?", a: "A number from 0 to 100 that starts at 100 and drops with resource pressure, late check-ins and open critical alerts. Offline devices score 0." },
      { q: "What does “Security at risk” mean?", a: "At least one security check failed: antivirus off or out of date, firewall off, the disk not encrypted, or no Windows updates for over 35 days. The device's Security tab shows which check failed and how to fix it." },
      { q: "How do I install Windows updates?", a: <>Open <Link href="/updates" className="text-primary underline underline-offset-2">Updates</Link>, tick the PCs and choose Check for updates. When the results are in, choose what to install (security updates, security and critical, or all except feature upgrades) and whether PCs may restart (with a 10-minute warning), then Install on selected. Checks and installs run in the background on each PC, so it keeps reporting while they work. To patch automatically, use the ready-made automation &quot;Install security updates every Sunday at 3:00&quot;.</> },
      { q: "How do I install an app on several PCs?", a: <>Add it to the <Link href="/software/library" className="text-primary underline underline-offset-2">App library</Link> (common apps are one click; others need their winget ID, or an https link to an MSI and its SHA-256), then choose Deploy and pick PCs, a group or every PC. Each PC&apos;s result appears on the deployment page. winget comes with Windows 10 and 11 (App Installer); if a PC doesn&apos;t have it, use an MSI.</> },
      { q: "Can SentinelOS fix things automatically?", a: <>Yes, with <Link href="/automation" className="text-primary underline underline-offset-2">Automation</Link>. An automation runs one approved command on a schedule (for example, every Sunday at 3:00) or on a PC when an alert opens there (for example, restart a critical service that stopped, or free up space when a disk is nearly full). Only administrators can create them, and every run is recorded.</> },
      { q: "How do I get alerts by email or in Teams?", a: <>Go to <Link href="/settings#notifications" className="text-primary underline underline-offset-2">Settings › Notifications</Link>. For email, enter your email server first. For Microsoft Teams, Slack or Discord, paste the channel&apos;s webhook link. Use Send test to check it works. Each alert includes what changed on the PC beforehand.</> },
      { q: "How do I connect to a PC's screen?", a: "Open the device and choose Remote access. Remote control shows the screen of whoever is signed in and lets you use the mouse and keyboard, right inside SentinelOS. It works on every Windows edition, including Home, and nothing is installed. The person at the PC sees a banner with your name and can stop sharing at any time. It works wherever the PC is: on your network, or through your SentinelOS Relay when it's away. Remote Desktop uses Windows' own Remote Desktop, which needs Windows Pro, Enterprise or Education. In the desktop app it goes through SentinelOS too, so it also works on any network and nothing on the PC is opened to the network; SentinelOS can turn it on, and you sign in with an account on that PC." },
      { q: "Can I reach PCs that aren't in the office?", a: "Yes. The simplest way is a SentinelOS Relay: set one up for free (Settings > Device connections has the link) and Windows PCs check in, run commands and take remote control from any network, with nothing to install and no ports to open. The relay only passes encrypted traffic, because PCs still check this console's certificate inside it. You can also use a VPN such as Tailscale, NetBird, ZeroTier, WireGuard or Headscale: agents report their VPN address and learn the console's new addresses, and Remote desktop offers the VPN address when the PC isn't on your network. SentinelOS never opens Remote Desktop to the internet." },
      { q: "How do I find out what changed on a PC?", a: "Open the device and choose the Changes tab. SentinelOS compares every report with the one before and records software installs, updates and removals, new or changed services, Windows updates, security settings turned on or off, and network changes. Every alert also lists what changed on that PC in the 24 hours before it started, with the likeliest causes marked Likely related. Tickets created from an alert include the same list." },
      { q: "What does the Security page show?", a: <>The <Link href="/security" className="text-primary underline underline-offset-2">Security</Link> page brings Microsoft Defender, the firewall, BitLocker, missing updates, threats Defender found, unexpected local administrators and remote access tools into one place. You can start a Defender scan or update definitions on many PCs at once, turn on safe-browsing DNS, block websites, and block apps (try audit mode first to see what would be blocked). SentinelOS works with Defender; it is not an antivirus itself.</> },
      { q: "How do I cut a PC off the network?", a: "If a PC may be infected, open it and use Isolate this PC on its Security tab (administrators only). Windows Firewall then blocks everything except SentinelOS, so you can still run scans and fixes. You can set it to release itself after some hours. Choose Release on the PC's page when it's clean. If the PC can't reach SentinelOS once isolated, it undoes the isolation by itself." },
      { q: "How do I make a report?", a: <>Open <Link href="/reports" className="text-primary underline underline-offset-2">Reports</Link>, start from a ready-made report or choose what to report on (PCs, alerts, tickets, software, updates or changes), then pick columns, filters and an optional grouping. Download it as CSV or save it to use again. Saved reports can be shared with the team.</> },
      { q: "What can the AI assistant do?", a: <>It explains an alert in plain words with its likely cause, summarises a PC&apos;s health and drafts a reply to a ticket. It uses a free model running on your own computer or server through Ollama, so nothing goes to an AI company. Turn it on in <Link href="/settings#ai" className="text-primary underline underline-offset-2">Settings › AI assistant</Link>. It only explains and drafts: you check the facts and send replies yourself.</> },
      { q: "Why was I warned about a remote access tool?", a: <>Tools like AnyDesk and TeamViewer are often used in scams. If your team uses one on purpose, add it to the approved list on the <Link href="/security" className="text-primary underline underline-offset-2">Security</Link> page and the alerts stop.</> },
      { q: "What is an employee page?", a: <>Click an employee&apos;s name on <Link href="/employees" className="text-primary underline underline-offset-2">Employees</Link> to see everything about them in one place: their PCs and how healthy they are, their tickets, open alerts, recent changes on their PCs and their Windows account.</> },
      { q: "How often does information update?", a: "Health readings every minute. Installed software, services, network details and security checks every hour, and shortly after the agent is installed. The dashboard refreshes itself every 30 seconds." },
    ],
  },
  {
    title: "Helpdesk",
    items: [
      { q: "How can staff ask for help?", a: <>Turn on the staff portal: open an employee and choose Give portal access. They get a link to choose a password and can then raise tickets, follow them and reply, from any computer on your network. The agent can also add a Get IT help shortcut to their desktop (<Link href="/settings#helpdesk" className="text-primary underline underline-offset-2">Settings › Helpdesk</Link>). Staff only see their own tickets and none of the console.</> },
      { q: "Can people email the helpdesk?", a: <>Yes. Connect a helpdesk mailbox in <Link href="/settings#helpdesk" className="text-primary underline underline-offset-2">Settings › Helpdesk</Link>. Every new email becomes a ticket, and replies to SentinelOS emails go onto the right ticket. Emails from people who aren&apos;t employees are ignored unless you allow them.</> },
      { q: "Does the person get emails about their ticket?", a: "Yes, when they're linked to the ticket and your email server is set up: when it's created, when a technician replies (not internal notes) and when it's resolved. You can turn this off in Settings › Helpdesk." },
      { q: "How do ticket deadlines (SLAs) work?", a: "Each priority has a time to first reply and a time to resolve, counted in working hours you set. The clock pauses while a ticket waits on the requester. Tickets show when they're due, the Overdue view lists late ones, and your alert channels get a message before and when one is late." },
      { q: "Can I check someone's Microsoft 365 account?", a: <>Yes. Connect Microsoft 365 in <Link href="/settings#m365" className="text-primary underline underline-offset-2">Settings</Link> (it explains the app registration step by step). An employee&apos;s page then shows whether their account is blocked, when they last signed in, their sign-in methods and licences, in plain words. Technicians can unblock sign-in or sign the person out everywhere; only administrators can block. SentinelOS never sees or changes passwords.</> },
    ],
  },
  {
    title: "Fixing problems",
    items: [
      { q: "How do I use Troubleshoot?", a: <>Open the device and choose the <strong>Troubleshoot</strong> tab. It suggests fixes for the PC&apos;s open alerts, and lists fixes for common problems: internet and DNS, printing, Windows Update, the clock, system files and low disk space. Each fix checks the problem first, makes the change only if something is wrong, then checks again and shows you a before and after table.</> },
      { q: "The agent stopped working on a PC", a: "Agents from version 0.5 install a second scheduled task, SentinelOS Agent Watchdog, that runs every 30 minutes and puts the main task back if it was deleted, turned off or stuck. Every repair is reported on the device's Overview under Agent health. If the PC stays offline, the card lists what to check, and the Repair agent command reinstalls the agent's tasks while the PC can still be reached." },
      { q: "How do I run a command on a computer?", a: "Open the device and go to Commands. Pick an approved command, fill in any fields and click Run. An online PC starts it within a few seconds. Commands that change the computer, like restarting it, ask you to confirm first." },
      { q: "Can I run my own script?", a: "No. Only commands on the approved list can run. This stops a mistyped or malicious script from reaching every computer, and every run is logged with your name." },
      { q: "What should I do with an alert?", a: "Acknowledge it so your team knows someone is on it, follow the suggested fix, and resolve it, or create a ticket if it needs more work. Most alerts close on their own when the problem clears." },
      { q: "A computer shows Offline but it's switched on", a: "Check that it's connected to the network and can reach this computer. Make sure SentinelOS is running here (look for its icon in the system tray). On the computer, check the SentinelOS Agent task in Task Scheduler and the log at C:\\ProgramData\\SentinelOS\\Agent\\agent.log." },
    ],
  },
  {
    title: "Accounts, data and security",
    items: [
      { q: "How do I add another technician?", a: <>Go to <Link href="/settings#users" className="text-primary underline underline-offset-2">Settings › Console users</Link> and click Add user. Technicians can troubleshoot devices; Viewers can only look; Administrators can also manage users, remove devices and see the audit log.</> },
      { q: "Where is my data stored?", a: "In the desktop app, everything stays on this computer, in your SentinelOS data folder (File › Open Data Folder). Nothing is sent to the internet unless you connect something that needs it: your email server, a Teams, Slack or Discord channel, or Microsoft 365. Use File › Back Up Database to save a copy." },
      { q: "Is the connection to my computers secure?", a: "Yes. Agents connect over HTTPS and only trust this console's own certificate, whose fingerprint is built into the install command. Each computer gets its own secret, and only a hash of it is stored here." },
      { q: "How do I turn on two-step sign-in?", a: <>Go to <Link href="/settings#two-step" className="text-primary underline underline-offset-2">Settings › Two-step sign-in</Link>, scan the QR code with an authenticator app such as Microsoft Authenticator or Google Authenticator, and enter the code it shows. Save the 10 recovery codes: each lets you sign in once without your phone. If someone loses their phone and their codes, an administrator can reset two-step sign-in for them under Console users. After restoring a backup on a different computer, sign in with a recovery code.</> },
      { q: "How do I check or unlock a Windows account?", a: <>Install the agent on a domain controller or a PC with the Active Directory tools, then use <Link href="/directory" className="text-primary underline underline-offset-2">Directory</Link>. Checking an account explains in plain words why someone can&apos;t sign in and offers the fix, such as unlocking it. SentinelOS never sees or sets passwords: it can require a password change at the next sign-in, and that&apos;s all.</> },
      { q: "Can I get data out with an API?", a: <>Yes. Create a token in <Link href="/settings#api" className="text-primary underline underline-offset-2">Settings</Link> and read the <Link href="/help/api" className="text-primary underline underline-offset-2">API guide</Link>. The API is read-only.</> },
      { q: "Does the desktop app back itself up?", a: "Yes. It saves a backup of your data every 6 hours and keeps the last 7. Choose File, then Open Automatic Backups, to see them. You can also make one by hand with File, then Back Up Database." },
      { q: "An administrator forgot their password", a: "In the desktop app, choose Help, then Reset an Administrator's Password. It sets a new random password, copies it for you, and can also turn off two-step sign-in if their phone is lost. You need to be signed in to Windows on the computer that runs SentinelOS." },
      { q: "Who did what?", a: <>Every sign-in, change and command is recorded in the <Link href="/audit" className="text-primary underline underline-offset-2">Audit Logs</Link> (administrators only), and you can export it as CSV.</> },
    ],
  },
];

export default function HelpPage() {
  return (
    <div className="mx-auto max-w-[900px]">
      <PageHeader title="Help" description="Answers to the questions people ask most." />
      <div className="space-y-6">
        {SECTIONS.map((s) => (
          <section key={s.title}>
            <h2 className="mb-2 text-sm font-semibold text-muted-foreground">{s.title}</h2>
            <Card className="divide-y">
              {s.items.map((i) => (
                <details key={i.q} className="group px-4 py-3">
                  <summary className="cursor-pointer select-none list-none text-sm font-medium marker:hidden group-open:text-primary">
                    <span className="mr-2 inline-block transition-transform group-open:rotate-90">›</span>
                    {i.q}
                  </summary>
                  <div className="mt-2 pl-4 text-sm leading-relaxed text-muted-foreground">{i.a}</div>
                </details>
              ))}
            </Card>
          </section>
        ))}
      </div>
    </div>
  );
}

/**
 * Scripts for Mac and Linux computers. They run with bash as root. Parameters arrive only as
 * environment variables (SENTINEL_<NAME>), already checked against the template's rules, and are
 * always quoted. Output is plain text.
 */
import type { TemplateSeed } from "./command-templates";

const BOTH = ["linux", "macos"];

export const UNIX_TEMPLATES: TemplateSeed[] = [
  {
    key: "unix-system-info",
    name: "Get system information",
    description: "Shows the operating system, uptime, memory, disks and network addresses.",
    platforms: BOTH,
    script: String.raw`echo "== System =="; uname -a
if [ -r /etc/os-release ]; then . /etc/os-release; echo "$PRETTY_NAME"; fi
command -v sw_vers >/dev/null && sw_vers
echo; echo "== Uptime =="; uptime
echo; echo "== Memory =="
if [ -r /proc/meminfo ]; then free -h 2>/dev/null || head -5 /proc/meminfo; else vm_stat | head -8; fi
echo; echo "== Disks =="; df -h 2>/dev/null | grep -v -E '^(tmpfs|devfs|map |overlay|udev)'
echo; echo "== Network =="
if command -v ip >/dev/null; then ip -brief address; elif command -v ifconfig >/dev/null; then ifconfig | grep -E '^[a-z]|inet '; else hostname -I 2>/dev/null; fi
exit 0`,
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 60,
    requiresConfirmation: false,
  },
  {
    key: "unix-top-processes",
    name: "Show the busiest programs",
    description: "Lists the 15 programs using the most CPU and the 15 using the most memory.",
    platforms: BOTH,
    script: String.raw`if [ "$(uname)" = Darwin ]; then cpu="ps -Ao pid,pcpu,pmem,user,comm -r"; mem="ps -Ao pid,pmem,pcpu,user,comm -m"
else cpu="ps -eo pid,pcpu,pmem,user,comm --sort=-pcpu"; mem="ps -eo pid,pmem,pcpu,user,comm --sort=-pmem"; fi
echo "== Most CPU =="; $cpu | head -16
echo; echo "== Most memory =="; $mem | head -16`,
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 60,
    requiresConfirmation: false,
  },
  {
    key: "unix-disk-usage",
    name: "Find what's filling the disk",
    description: "Shows free space and the largest folders under a starting folder.",
    platforms: BOTH,
    script: String.raw`dir="$SENTINEL_FOLDER"; [ -n "$dir" ] || dir=/
df -h "$dir"; echo
echo "Largest folders in $dir:"
du -x -k -d 2 "$dir" 2>/dev/null | sort -rn | head -20 | awk '{ printf "%8.1f GB  %s\n", $1/1048576, substr($0, index($0,$2)) }'`,
    parameters: [{ name: "Folder", type: "string", pattern: "^/[A-Za-z0-9 ._/-]{0,200}$", required: false, description: "Folder to look in (default /)" }],
    risk: "READ_ONLY",
    timeoutSec: 300,
    requiresConfirmation: false,
  },
  {
    key: "unix-recent-logs",
    name: "Show recent errors from the system log",
    description: "Shows the last errors and warnings the system logged.",
    platforms: BOTH,
    script: String.raw`n="$SENTINEL_HOURS"; [ -n "$n" ] || n=24
if command -v journalctl >/dev/null; then journalctl --since "$n hours ago" -p warning --no-pager -n 200
elif command -v log >/dev/null; then log show --last "$n"h --predicate 'messageType == error OR messageType == fault' --style compact 2>/dev/null | tail -200
else tail -200 /var/log/syslog 2>/dev/null || tail -200 /var/log/messages; fi`,
    parameters: [{ name: "Hours", type: "int", min: 1, max: 168, required: false, description: "How many hours back (default 24)" }],
    risk: "READ_ONLY",
    timeoutSec: 120,
    requiresConfirmation: false,
  },
  {
    key: "linux-check-updates",
    name: "Check for updates (Linux)",
    description: "Lists available package updates with apt, dnf, yum or zypper. Installs nothing.",
    platforms: ["linux"],
    script: String.raw`if command -v apt-get >/dev/null; then apt-get update -qq >/dev/null 2>&1; apt list --upgradable 2>/dev/null | tail -n +2
elif command -v dnf >/dev/null; then dnf -q check-update; [ $? -eq 1 ] && exit 1; true
elif command -v yum >/dev/null; then yum -q check-update; true
elif command -v zypper >/dev/null; then zypper -q list-updates
else echo "No supported package manager found (apt, dnf, yum or zypper)."; exit 1; fi
[ -f /var/run/reboot-required ] && echo && echo "A restart is needed to finish earlier updates."
exit 0`,
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 600,
    requiresConfirmation: false,
  },
  {
    key: "linux-install-updates",
    name: "Install updates (Linux)",
    description: "Installs all available package updates. It doesn't restart the computer.",
    platforms: ["linux"],
    script: String.raw`export DEBIAN_FRONTEND=noninteractive
if command -v apt-get >/dev/null; then apt-get update -qq && apt-get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold upgrade
elif command -v dnf >/dev/null; then dnf -y upgrade
elif command -v yum >/dev/null; then yum -y update
elif command -v zypper >/dev/null; then zypper -n update
else echo "No supported package manager found."; exit 1; fi
rc=$?
[ -f /var/run/reboot-required ] && echo "A restart is needed to finish the updates."
exit $rc`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 3600,
    requiresConfirmation: true,
  },
  {
    key: "macos-check-updates",
    name: "Check for updates (Mac)",
    description: "Lists available macOS and Apple software updates. Installs nothing.",
    platforms: ["macos"],
    script: String.raw`softwareupdate --list 2>&1`,
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 600,
    requiresConfirmation: false,
  },
  {
    key: "unix-restart-service",
    name: "Restart a service",
    description: "Restarts a system service (systemd on Linux, launchd on Mac) and shows its status.",
    platforms: BOTH,
    script: String.raw`s="$SENTINEL_SERVICE"
if command -v systemctl >/dev/null; then systemctl restart -- "$s" && systemctl --no-pager status -- "$s" | head -15
else launchctl kickstart -k "system/$s" && launchctl print "system/$s" | head -15; fi`,
    parameters: [{ name: "Service", type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9@._-]{0,120}$", required: true, description: "Service name, like cups or com.apple.cupsd" }],
    risk: "DISRUPTIVE",
    timeoutSec: 120,
    requiresConfirmation: true,
  },
  {
    key: "unix-restart",
    name: "Restart the computer",
    description: "Restarts the computer after a delay so the person using it can save their work.",
    platforms: BOTH,
    script: String.raw`m="$SENTINEL_MINUTES"; [ -n "$m" ] || m=5
wall "This computer will restart in $m minutes for IT maintenance. Please save your work." 2>/dev/null
echo "Restarting in $m minutes."
shutdown -r +"$m" "Restart by IT" >/dev/null 2>&1 &
exit 0`,
    parameters: [{ name: "Minutes", type: "int", min: 1, max: 120, required: false, description: "Minutes before the restart (default 5)" }],
    risk: "DESTRUCTIVE",
    timeoutSec: 60,
    requiresConfirmation: true,
  },
];

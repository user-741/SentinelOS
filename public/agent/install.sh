#!/bin/bash
# SentinelOS agent installer for Mac and Linux. Run through the command shown in SentinelOS > Add device.
#   sudo bash install.sh --servers https://host:47320[,https://ip:47320] --token set_... [--pin <base64 key hash>]
umask 077
export LC_ALL=C
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

say() { printf '%s\n' "$*"; }
fail() { say ""; say "SentinelOS agent was not installed: $*"; exit 1; }

SERVERS="" TOKEN="" PIN=""
while [ $# -gt 0 ]; do
  case "$1" in
    --servers) SERVERS=$2; shift 2 ;;
    --token) TOKEN=$2; shift 2 ;;
    --pin) PIN=$2; shift 2 ;;
    *) fail "unknown option $1" ;;
  esac
done

[ "$(id -u)" = 0 ] || fail "please run it with sudo."
case "$TOKEN" in set_*) ;; *) fail "the enrolment code is missing." ;; esac
echo "$SERVERS" | tr ',' '\n' | grep -qvE '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$' && fail "the console address isn't valid."
case "$PIN" in '' | *[!A-Za-z0-9+/=]*) [ -z "$PIN" ] || fail "the certificate pin isn't valid." ;; esac
for t in curl awk sed openssl; do command -v $t >/dev/null 2>&1 || fail "this computer is missing '$t'. Install it and try again."; done

OS=$(uname -s)
if [ "$OS" = Darwin ]; then
  ROOT="/Library/Application Support/SentinelOS"
  major=$(sw_vers -productVersion | cut -d. -f1)
  [ "$major" -ge 12 ] 2>/dev/null || fail "SentinelOS needs macOS 12 or later."
else
  ROOT=/var/lib/sentinelos
  [ "$OS" = Linux ] || fail "this system ($OS) isn't supported yet."
fi

say "Installing the SentinelOS agent..."
mkdir -p "$ROOT/tmp" && chmod 700 "$ROOT" || fail "could not create $ROOT"

TLS=()
[ -n "$PIN" ] && TLS=(-k --pinnedpubkey "sha256//$PIN")
server=""
for s in $(echo "$SERVERS" | tr ',' ' '); do
  if curl -fsS --max-time 30 "${TLS[@]}" -o "$ROOT/tmp/agent.sh" "$s/agent/agent.sh" && curl -fsS --max-time 30 "${TLS[@]}" -o "$ROOT/tmp/uninstall.sh" "$s/agent/uninstall.sh"; then server=$s; break; fi
  say "  $s is not reachable, trying the next address..."
done
[ -n "$server" ] || fail "could not reach SentinelOS. Make sure it is open on the other computer and both computers are on the same network."
bash -n "$ROOT/tmp/agent.sh" && bash -n "$ROOT/tmp/uninstall.sh" || fail "the downloaded agent is damaged. Try again."
mv -f "$ROOT/tmp/agent.sh" "$ROOT/agent.sh"; mv -f "$ROOT/tmp/uninstall.sh" "$ROOT/uninstall.sh"
chmod 700 "$ROOT/agent.sh" "$ROOT/uninstall.sh"

# Keep the same identity when reinstalling, so the computer keeps its history.
id=$(sed -n 's/^AGENT_ID=//p' "$ROOT/config" 2>/dev/null)
case "$id" in ????????-????-????-????-????????????) ;; *)
  if [ -r /proc/sys/kernel/random/uuid ]; then id=$(cat /proc/sys/kernel/random/uuid); else id=$(uuidgen); fi ;;
esac
id=$(echo "$id" | tr 'A-Z' 'a-z')
ordered=$(printf '%s\n%s\n' "$server" "$(echo "$SERVERS" | tr ',' '\n')" | awk 'NF && !seen[$0]++' | paste -sd, -)
printf 'SERVERS=%s\nPIN=%s\nAGENT_ID=%s\n' "$ordered" "$PIN" "$id" >"$ROOT/config"
chmod 600 "$ROOT/config"

say "Connecting this computer to SentinelOS..."
bash "$ROOT/agent.sh" --enroll "$TOKEN" || fail "enrolment failed. $(tail -1 "$ROOT/agent.log" 2>/dev/null)"

# Run every minute, and at start-up.
if [ "$OS" = Darwin ]; then
  plist=/Library/LaunchDaemons/com.sentinelos.agent.plist
  cat >"$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.sentinelos.agent</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$ROOT/agent.sh</string><string>--run</string></array>
  <key>StartInterval</key><integer>60</integer>
  <key>RunAtLoad</key><true/>
  <key>AbandonProcessGroup</key><true/>
  <key>StandardErrorPath</key><string>$ROOT/agent.err</string>
</dict></plist>
PLIST
  chown root:wheel "$plist"; chmod 644 "$plist"
  launchctl bootout system "$plist" 2>/dev/null
  launchctl bootstrap system "$plist" || fail "could not start the agent with launchd."
  how="launchd daemon com.sentinelos.agent"
elif command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  cat >/etc/systemd/system/sentinelos-agent.service <<UNIT
[Unit]
Description=SentinelOS agent check-in
After=network-online.target

[Service]
Type=oneshot
ExecStart=/bin/bash $ROOT/agent.sh --run
# Scripts started by the agent keep running after the check-in finishes.
KillMode=process
TimeoutStartSec=300
UNIT
  cat >/etc/systemd/system/sentinelos-agent.timer <<UNIT
[Unit]
Description=SentinelOS agent, every minute

[Timer]
OnBootSec=30
OnUnitActiveSec=60
AccuracySec=5

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload && systemctl enable --now sentinelos-agent.timer >/dev/null 2>&1 || fail "could not start the systemd timer."
  how="systemd timer sentinelos-agent.timer"
elif [ -d /etc/cron.d ]; then
  printf '* * * * * root /bin/bash "%s/agent.sh" --run >/dev/null 2>&1\n' "$ROOT" >/etc/cron.d/sentinelos-agent
  chmod 644 /etc/cron.d/sentinelos-agent
  how="cron job /etc/cron.d/sentinelos-agent"
else
  fail "this computer has neither systemd nor cron, so the agent can't run on a schedule."
fi
SENTINEL_NO_LISTEN=1 bash "$ROOT/agent.sh" --run

say ""
say "Done. $(hostname -s 2>/dev/null || hostname) is now monitored by SentinelOS."
say "It will appear in the console within a minute. You can close this window."
say "Agent files: $ROOT   Runs as: $how"

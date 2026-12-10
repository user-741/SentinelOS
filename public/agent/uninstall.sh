#!/bin/bash
# Removes the SentinelOS agent from this Mac or Linux computer. Run with sudo.
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
[ "$(id -u)" = 0 ] || { echo "Please run it with sudo."; exit 1; }
if [ "$(uname -s)" = Darwin ]; then
  ROOT="/Library/Application Support/SentinelOS"
  launchctl bootout system /Library/LaunchDaemons/com.sentinelos.agent.plist 2>/dev/null
  rm -f /Library/LaunchDaemons/com.sentinelos.agent.plist
else
  ROOT=/var/lib/sentinelos
  if command -v systemctl >/dev/null 2>&1; then
    systemctl disable --now sentinelos-agent.timer >/dev/null 2>&1
    rm -f /etc/systemd/system/sentinelos-agent.timer /etc/systemd/system/sentinelos-agent.service
    systemctl daemon-reload >/dev/null 2>&1
  fi
  rm -f /etc/cron.d/sentinelos-agent
fi
# Stop scripts the agent started, then remove its folder.
for p in "$ROOT"/jobs/*.pid; do [ -f "$p" ] && kill "$(cat "$p")" 2>/dev/null; done
case "$ROOT" in /var/lib/sentinelos | "/Library/Application Support/SentinelOS") rm -rf "$ROOT" ;; esac
echo "The SentinelOS agent has been removed."

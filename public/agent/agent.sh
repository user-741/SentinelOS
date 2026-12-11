#!/bin/bash
# SentinelOS agent for Mac and Linux.
# Runs every minute as root (systemd timer, cron, or a launchd daemon on Mac). Needs bash 3.2+, curl, awk,
# sed and openssl, which every supported system has. Talks only to the SentinelOS console it was
# installed from, pinned to that console's public key when it uses a self-signed certificate.
# Only runs code signed with the SentinelOS release key: its own updates, and scripts that are in the
# signed list of approved scripts (commands.json). Even a console that was taken over can't change that.
#
#   agent.sh --enroll <token>   first connection (run by install.sh)
#   agent.sh --run              one check-in (what the timer runs)
#   agent.sh --job <id> <sec>   internal: run one queued script and report the result

AGENT_VERSION=0.7.1
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
umask 077
export LC_ALL=C

OS=$(uname -s)
if [ "$OS" = Darwin ]; then ROOT="/Library/Application Support/SentinelOS"; PLATFORM=macos; else ROOT=/var/lib/sentinelos; PLATFORM=linux; fi
LOG="$ROOT/agent.log"
CONFIG="$ROOT/config"
HEADERS="$ROOT/auth-header"
TMP="$ROOT/tmp"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >>"$LOG"; }
err() { log "ERROR $*"; }
cfg() { sed -n "s/^$1=//p" "$CONFIG" 2>/dev/null | head -1; }
num() { case "$1" in '' | *[!0-9.]*) printf '0' ;; *) printf '%s' "$1" ;; esac; }

# JSON string escaping: backslash and quotes, drop control characters, newlines become \n.
jesc() { sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr '\t' ' ' | tr -d '\000-\010\013-\037' | awk 'NR>1{printf "\\n"}{printf "%s",$0}'; }
jstr() { printf '"'; printf '%s' "$1" | jesc; printf '"'; }
# Tab-separated rows, escaped for JSON but tabs kept as separators.
tsv_safe() { sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr -d '\000-\010\013-\037'; }

TLS=()
setup_tls() {
  local pin
  pin=$(cfg PIN)
  if [ -n "$pin" ]; then TLS=(-k --pinnedpubkey "sha256//$pin"); else TLS=(); fi
}

# POST a JSON file to the first console address that answers. Sets CODE (000 = none answered) and CUR.
CUR="" CODE=000
post() {
  local path=$1 body=$2 out=$3 s auth=()
  [ -f "$HEADERS" ] && auth=(-H "@$HEADERS")
  CODE=000
  for s in $(cfg SERVERS | tr ',' ' '); do
    CODE=$(curl -sS --max-time 60 "${TLS[@]}" "${auth[@]}" -H 'content-type: application/json' -H "user-agent: SentinelOS-Agent/$AGENT_VERSION ($PLATFORM)" -X POST --data-binary "@$body" -o "$out" -w '%{http_code}' "$s$path" 2>>"$LOG")
    if [ -n "$CODE" ] && [ "$CODE" != 000 ]; then CUR=$s; return 0; fi
    CODE=000
  done
}
# ---------- Release signatures ----------
# Public half of the SentinelOS release key. Signatures cover the file with carriage returns removed.
RELEASE_KEY='-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAvxl0syGMotXkzbiNzVg2
+LSnt0zjvuBR8zePZ/TTrzUgUoyPkijtB9CjiJ/59R68dNvx8abDiM5ZIlaqM+Hh
vRAe+mBhHamyvLp/tmAcn1QDQ0e1J+74FAMsgyhMw8TxectYxFF1MiNAM6E4yh/q
cXMRVhpbNF/NbKBuQu7H34zydxMPcaD8oSLu2NrisIvbJCrn7voN6PoWgCmoTW1G
UTSzA6msdapSO5bFci1/BAVzpvHTPEKApD/b+34SvEVnvyx+V2gD1OqBf9jvjAYX
XFkC5zi0h1+bG82/4pOYKcfAjKSFmK+OL/yU5aFsGNduyjPfZKexblazSA2k5Yte
9kTYiaXIuknt9p+kwaN6p5UPGNtKKUe2Oz6FfIJrXXBQPiesbEz3PnlAPIf5PVAm
HiS9xBJyFgXoAgYXU2g7J1RWJl+aUXuSBU/YNz6rlPcJF/YspoT5bcBfHsA9mFOT
6IYgt1K5qoVxaShXLX+3WJqswD+m/WN3ir95i91RsrJLAgMBAAE=
-----END PUBLIC KEY-----'

# verified <file> <base64 signature file>: true only if the file is signed with the release key.
verified() {
  printf '%s\n' "$RELEASE_KEY" >"$TMP/release-key.pem"
  tr -d '\r' <"$1" >"$TMP/canonical" || return 1
  openssl base64 -d -A <"$2" >"$TMP/signature.bin" 2>/dev/null || return 1
  openssl dgst -sha256 -verify "$TMP/release-key.pem" -signature "$TMP/signature.bin" "$TMP/canonical" >/dev/null 2>&1
}
sha256_of() { tr -d '\r' <"$1" | openssl dgst -sha256 | awk '{print $NF}'; }
sig_problem() { err "Signature check: $*"; printf '%s\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >"$ROOT/signature-error"; }

# fetch_signed <name> <out>: downloads a file and its signature and keeps it only if it is signed.
fetch_signed() {
  curl -fsS --max-time 60 "${TLS[@]}" -o "$2.tmp" "$CUR/agent/$1" 2>>"$LOG" &&
    curl -fsS --max-time 60 "${TLS[@]}" -o "$2.sig.tmp" "$CUR/agent/$1.sig" 2>>"$LOG" || { rm -f "$2.tmp" "$2.sig.tmp"; return 1; }
  if verified "$2.tmp" "$2.sig.tmp"; then mv -f "$2.tmp" "$2" && mv -f "$2.sig.tmp" "$2.sig"; else rm -f "$2.tmp" "$2.sig.tmp"; sig_problem "$1 from the console is not signed with the SentinelOS release key"; return 1; fi
}

# Keeps the signed list of approved scripts up to date with the console's.
update_commands() {
  local want=$1 f="$ROOT/commands.json"
  [ -n "$want" ] && [ -f "$f" ] && [ "$(sha256_of "$f")" = "$want" ] && return 0
  [ -n "$CUR" ] && fetch_signed commands.json "$f" && log "Updated the signed list of approved scripts"
}

# approved <script file>: true if the script is in the signed list of approved scripts.
approved() {
  local f="$ROOT/commands.json" h
  [ -f "$f" ] && [ -f "$f.sig" ] && verified "$f" "$f.sig" || { update_commands ""; [ -f "$f" ] && verified "$f" "$f.sig" || return 1; }
  h=$(sha256_of "$1")
  grep -q "\"script\": \"$h\"" "$f"
}

jget() { sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p" "$2" | head -1; }
jnum() { sed -n "s/.*\"$1\":\([0-9][0-9]*\).*/\1/p" "$2" | head -1; }
jbool() { grep -q "\"$1\":true" "$2"; }

# ---------- Facts ----------
facts() {
  local host osn osv osb make model serial cpu cores ram dtotal dfree ip macaddr up vpn df_line
  host=$(hostname -s 2>/dev/null || hostname)
  if [ "$PLATFORM" = macos ]; then
    osn=macOS; osv=$(sw_vers -productVersion); osb=$(sw_vers -buildVersion)
    make=Apple; model=$(sysctl -n hw.model 2>/dev/null)
    serial=$(ioreg -rd1 -c IOPlatformExpertDevice 2>/dev/null | sed -n 's/.*"IOPlatformSerialNumber" = "\(.*\)"/\1/p')
    cpu=$(sysctl -n machdep.cpu.brand_string 2>/dev/null); cores=$(sysctl -n hw.ncpu)
    ram=$(sysctl -n hw.memsize)
    up=$(( $(date +%s) - $(sysctl -n kern.boottime | sed -n 's/^{ sec = \([0-9]*\),.*/\1/p') ))
    df_line=$(df -kP /System/Volumes/Data 2>/dev/null | tail -1); [ -n "$df_line" ] || df_line=$(df -kP / | tail -1)
    local ifc; ifc=$(route -n get default 2>/dev/null | awk '/interface:/{print $2}')
    [ -n "$ifc" ] && ip=$(ipconfig getifaddr "$ifc" 2>/dev/null) && macaddr=$(ifconfig "$ifc" 2>/dev/null | awk '/ether /{print $2}')
  else
    osn=Linux; osv=$(uname -r)
    if [ -r /etc/os-release ]; then osn=$(. /etc/os-release; printf '%s' "${NAME:-Linux}"); osv=$(. /etc/os-release; printf '%s' "${VERSION_ID:-$(uname -r)}"); fi
    osb=$(uname -r)
    make=$(cat /sys/class/dmi/id/sys_vendor 2>/dev/null); model=$(cat /sys/class/dmi/id/product_name 2>/dev/null); serial=$(cat /sys/class/dmi/id/product_serial 2>/dev/null)
    cpu=$(awk -F': ' '/^model name/{print $2; exit}' /proc/cpuinfo); cores=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 1)
    ram=$(awk '/^MemTotal:/{printf "%.0f", $2*1024}' /proc/meminfo)
    up=$(awk '{printf "%d", $1}' /proc/uptime)
    df_line=$(df -kP / | tail -1)
    ip=$(ip route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -1)
    local dev; dev=$(ip route get 1.1.1.1 2>/dev/null | sed -n 's/.* dev \([^ ]*\).*/\1/p' | head -1)
    [ -n "$dev" ] && macaddr=$(cat "/sys/class/net/$dev/address" 2>/dev/null)
    [ -n "$ip" ] || ip=$(hostname -I 2>/dev/null | awk '{print $1}')
  fi
  dtotal=$(echo "$df_line" | awk '{printf "%.0f", $2*1024}'); dfree=$(echo "$df_line" | awk '{printf "%.0f", $4*1024}')
  DISK_PCT=$(echo "$df_line" | awk '{gsub("%","",$5); print $5}')
  if command -v tailscale >/dev/null 2>&1; then vpn=$(tailscale status --json 2>/dev/null | sed -n 's/.*"DNSName": *"\([A-Za-z0-9.-]*\)".*/\1/p' | head -1 | sed 's/\.$//'); fi
  printf '{"hostname":%s,"osName":%s,"osVersion":%s,"osBuild":%s,"manufacturer":%s,"model":%s,"serialNumber":%s,"cpuModel":%s,"cpuCores":%s,"totalRamBytes":%s,"totalDiskBytes":%s,"freeDiskBytes":%s,"ipAddress":%s,"macAddress":%s,"vpnName":%s,"platform":"%s","uptimeSec":%s,"addresses":[%s]}' \
    "$(jstr "$host")" "$(jstr "$osn")" "$(jstr "${osv:-unknown}")" "$(jstr "$osb")" "$(jstr "$make")" "$(jstr "$model")" "$(jstr "$serial")" "$(jstr "$cpu")" \
    "$(num "${cores:-1}")" "$(num "$ram")" "$(num "$dtotal")" "$(num "$dfree")" "$(jstr "$ip")" "$(jstr "$macaddr")" "$(jstr "$vpn")" "$PLATFORM" "$(num "$up")" "$(addresses)"
}

# IPv4 addresses with their adapter names, for remote access over a VPN.
addresses() {
  if [ "$PLATFORM" = macos ]; then
    ifconfig 2>/dev/null | awk '/^[a-z]/{i=$1; sub(":$","",i)} /inet /{print i"\t"$2}'
  else
    if command -v ip >/dev/null 2>&1; then ip -o -4 addr show 2>/dev/null | awk '{split($4,a,"/"); print $2"\t"a[1]}'
    else for a in $(hostname -I 2>/dev/null); do printf 'eth\t%s\n' "$a"; done; fi
  fi | grep -v -E $'\t(127\\.|169\\.254\\.)' | head -16 | tsv_safe | awk -F'\t' 'BEGIN{n=0} $2~/^[0-9.]+$/{printf "%s{\"ip\":\"%s\",\"iface\":\"%s\"}", (n++?",":""), $2, $1}'
}

# ---------- Metrics ----------
metrics() {
  local cpu memp memused procs
  if [ "$PLATFORM" = macos ]; then
    cpu=$(top -l 2 -n 0 -s 1 2>/dev/null | awk '/CPU usage/{idle=$7} END{gsub("%","",idle); printf "%.1f", 100-idle}')
    local page; page=$(sysctl -n hw.pagesize)
    memused=$(vm_stat | awk -v p="$page" '/Pages active/{a=$3} /Pages wired/{w=$4} /occupied by compressor/{c=$5} END{gsub("\\.","",a); gsub("\\.","",w); gsub("\\.","",c); printf "%.0f", (a+w+c)*p}')
    memp=$(awk -v u="$memused" -v t="$(sysctl -n hw.memsize)" 'BEGIN{printf "%.1f", u*100/t}')
  else
    read -r _ a1 b1 c1 d1 e1 f1 g1 _ </proc/stat; sleep 1; read -r _ a2 b2 c2 d2 e2 f2 g2 _ </proc/stat
    cpu=$(awk -v t=$(( (a2+b2+c2+d2+e2+f2+g2) - (a1+b1+c1+d1+e1+f1+g1) )) -v i=$(( (d2+e2) - (d1+e1) )) 'BEGIN{ if (t<=0) print 0; else printf "%.1f", (t-i)*100/t }')
    memused=$(awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} END{printf "%.0f", (t-a)*1024}' /proc/meminfo)
    memp=$(awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} END{printf "%.1f", (t-a)*100/t}' /proc/meminfo)
  fi
  procs=$(ps -A -o pid= 2>/dev/null | wc -l | tr -d ' ')
  printf '{"cpuPercent":%s,"memoryPercent":%s,"memoryUsedBytes":%s,"diskPercent":%s,"processCount":%s}' "$(num "$cpu")" "$(num "$memp")" "$(num "$memused")" "$(num "${DISK_PCT:-0}")" "$(num "$procs")"
}

# ---------- Inventory (hourly, or when the console asks) ----------
apps() {
  if [ "$PLATFORM" = macos ]; then
    for a in /Applications/*.app /Applications/Utilities/*.app; do
      [ -f "$a/Contents/Info.plist" ] || continue
      v=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$a/Contents/Info.plist" 2>/dev/null)
      p=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$a/Contents/Info.plist" 2>/dev/null | awk -F. '{print $2}')
      printf '%s\t%s\t%s\n' "$(basename "$a" .app)" "$v" "$p"
    done
  elif command -v dpkg-query >/dev/null 2>&1; then
    dpkg-query -W -f='${Package}\t${Version}\t${Maintainer}\n' 2>/dev/null | sed 's/ <[^>]*>//'
  elif command -v rpm >/dev/null 2>&1; then
    rpm -qa --qf '%{NAME}\t%{VERSION}-%{RELEASE}\t%{VENDOR}\n' 2>/dev/null
  fi | head -3000 | tsv_safe | awk -F'\t' 'BEGIN{n=0} $1!=""{printf "%s{\"name\":\"%s\",\"version\":\"%s\",\"publisher\":\"%s\"}", (n++?",":""), substr($1,1,300), substr($2,1,100), substr($3,1,200)}'
}

services() {
  if [ "$PLATFORM" = macos ]; then
    launchctl list 2>/dev/null | awk 'NR>1 && $3!~/^com\.apple\.xpc\.launchd\.oneshot/{print $3"\t"$3"\t"($1=="-"?"Stopped":"Running")"\tAutomatic"}'
  elif command -v systemctl >/dev/null 2>&1; then
    systemctl list-unit-files --type=service --no-legend --no-pager 2>/dev/null | awk '{print $1"\t"$2}' >"$TMP/unitfiles"
    systemctl list-units --type=service --all --no-legend --no-pager --plain 2>/dev/null |
      awk -v f="$TMP/unitfiles" 'BEGIN{while((getline l < f)>0){split(l,x,"\t"); st[x[1]]=x[2]}}
        {name=$1; sub("\\.service$","",name); desc=""; for(i=5;i<=NF;i++) desc=desc (i>5?" ":"") $i
         s=($4=="running")?"Running":"Stopped"; e=st[$1]; t=(e=="enabled")?"Automatic":(e=="disabled"||e=="masked")?"Disabled":"Manual"
         print name"\t"desc"\t"s"\t"t}'
  fi | head -1500 | tsv_safe | awk -F'\t' 'BEGIN{n=0} $1!=""{printf "%s{\"name\":\"%s\",\"displayName\":\"%s\",\"state\":\"%s\",\"startType\":\"%s\"}", (n++?",":""), substr($1,1,200), substr($2,1,300), $3, $4}'
}

processes() {
  if [ "$PLATFORM" = macos ]; then ps -Ao pid=,pcpu=,rss=,user=,comm= -r; else ps -eo pid=,pcpu=,rss=,user=,comm= --sort=-pcpu; fi 2>/dev/null | head -100 |
    awk '{c=$5; for(i=6;i<=NF;i++) c=c" "$i; n=split(c,p,"/"); printf "%s\t%s\t%s\t%s\t%s\n", $1, $2, $3, $4, p[n]}' | tsv_safe |
    awk -F'\t' 'BEGIN{n=0} $1~/^[0-9]+$/{printf "%s{\"pid\":%s,\"name\":\"%s\",\"cpuPercent\":%s,\"memoryBytes\":%.0f,\"user\":\"%s\"}", (n++?",":""), $1, substr($5,1,260), $2+0, $3*1024, substr($4,1,120)}'
}

events() {
  [ "$PLATFORM" = linux ] && command -v journalctl >/dev/null 2>&1 || return 0
  journalctl -p 0..3 --since "-1h" -o short-iso --no-pager -q 2>/dev/null | tail -50 |
    awk '{t=$1; src=$3; sub(/\[[0-9]+\]:$/,"",src); sub(/:$/,"",src); m=""; for(i=4;i<=NF;i++) m=m (i>4?" ":"") $i; print t"\t"src"\t"m}' | tsv_safe |
    awk -F'\t' 'BEGIN{n=0} $1~/^[0-9]{4}-/{printf "%s{\"occurredAt\":\"%s\",\"source\":\"%s\",\"level\":\"ERROR\",\"message\":\"%s\"}", (n++?",":""), $1, substr($2,1,200), substr($3,1,2000)}'
}

health() {
  local errs lasterr
  errs=$(grep -c "^$(date -u +%Y-%m-%d).* ERROR " "$LOG" 2>/dev/null)
  lasterr=$(grep ' ERROR ' "$LOG" 2>/dev/null | tail -1 | cut -c1-400)
  local sigerr=""
  [ -n "$(find "$ROOT/signature-error" -mmin -1440 2>/dev/null)" ] && sigerr=$(cut -f2- "$ROOT/signature-error")
  printf '{"lastRunMs":%s,"errors24h":%s,"lastError":%s,"psVersion":%s,"backgroundJobs":%s,"signatureError":%s}' "$(num "$1")" "$(num "$errs")" "$(jstr "${lasterr#* ERROR }")" "$(jstr "bash $BASH_VERSION")" "$(ls "$ROOT/jobs" 2>/dev/null | grep -c '\.pid$')" "$(if [ -n "$sigerr" ]; then jstr "$sigerr"; else printf null; fi)"
}

# ---------- Jobs ----------
fetch_jobs() {
  printf '{}' >"$TMP/empty.json"
  post /api/agent/shell-jobs "$TMP/empty.json" "$TMP/jobs.txt"
  [ "$CODE" = 200 ] || { err "Could not collect scripts (HTTP $CODE)"; return; }
  mkdir -p "$ROOT/jobs"
  local tag id a b ids=""
  while read -r tag id a b; do
    case "$id" in *[!a-z0-9]* | '') continue ;; esac
    if [ "$tag" = JOB ]; then
      printf '%s' "$b" | openssl base64 -d -A >"$ROOT/jobs/$id.sh" 2>/dev/null || continue
      : >"$ROOT/jobs/$id.env"
      echo "$(num "$a")" >"$ROOT/jobs/$id.timeout"
      ids="$ids $id"
    elif [ "$tag" = P ]; then
      case "$a" in [A-Z]*) case "$a" in *[!A-Z0-9]*) continue ;; esac ;; *) continue ;; esac
      printf '%s\t%s\n' "$a" "$b" >>"$ROOT/jobs/$id.env"
    fi
  done <"$TMP/jobs.txt"
  # Start each script only once its parameters are written. They run on their own, so a long one
  # doesn't hold up the next check-in.
  for id in $ids; do
    if ! approved "$ROOT/jobs/$id.sh"; then
      sig_problem "Refused script $id: it isn't in the signed list of approved scripts"
      printf 'Refused by the agent: this script is not signed with the SentinelOS release key.' >"$ROOT/jobs/$id.refused"
      report_job "$id" FAILED -1 "" "$ROOT/jobs/$id.refused"
      rm -f "$ROOT/jobs/$id".*
      continue
    fi
    log "Running script $id"
    nohup bash "$ROOT/agent.sh" --job "$id" "$(cat "$ROOT/jobs/$id.timeout")" >/dev/null 2>&1 &
  done
}

report_job() { # id status exit stdoutFile stderrFile
  local f="$ROOT/jobs/$1.result.json"
  {
    printf '{"status":"%s"' "$2"
    [ -n "$3" ] && printf ',"exitCode":%s' "$(num "$3")"
    [ -n "$4" ] && { printf ',"stdout":"'; head -c 262144 "$4" | jesc; printf '"'; }
    [ -n "$5" ] && { printf ',"stderr":"'; head -c 65536 "$5" | jesc; printf '"'; }
    printf '}'
  } >"$f"
  post "/api/agent/jobs/$1" "$f" "$TMP/job-$1.out"
  [ "$CODE" = 200 ] || err "Could not report script $1 (HTTP $CODE)"
  rm -f "$f" "$TMP/job-$1.out"
}

run_job() {
  local id=$1 timeout=$2 dir="$ROOT/jobs" name val pid waited=0 status rc
  case "$id" in *[!a-z0-9]* | '') exit 1 ;; esac
  setup_tls
  report_job "$id" RUNNING
  (
    while IFS=$'\t' read -r name val; do
      export "SENTINEL_$name=$(printf '%s' "$val" | openssl base64 -d -A)"
    done <"$dir/$id.env"
    cd /tmp && exec bash "$dir/$id.sh"
  ) >"$dir/$id.stdout" 2>"$dir/$id.stderr" </dev/null &
  pid=$!
  echo "$pid" >"$dir/$id.pid"
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$waited" -ge "$timeout" ]; then kill -TERM "$pid" 2>/dev/null; sleep 5; kill -KILL "$pid" 2>/dev/null; status=TIMED_OUT; break; fi
    sleep 1; waited=$((waited + 1))
  done
  wait "$pid" 2>/dev/null; rc=$?
  [ -n "$status" ] || { [ "$rc" = 0 ] && status=SUCCEEDED || status=FAILED; }
  report_job "$id" "$status" "$rc" "$dir/$id.stdout" "$dir/$id.stderr"
  log "Script $id finished: $status ($rc)"
  rm -f "$dir/$id".*
}

# ---------- Self-update and removal ----------
self_update() {
  local want=$1 f="$TMP/agent.sh.new"
  [ -n "$want" ] && [ "$want" != "$AGENT_VERSION" ] && [ -n "$CUR" ] || return 0
  if fetch_signed agent.sh "$f" && bash -n "$f" && grep -q "^AGENT_VERSION=$want$" "$f"; then
    rm -f "$f.sig"; mv -f "$f" "$ROOT/agent.sh" && chmod 700 "$ROOT/agent.sh" && log "Updated the agent to $want"
  else
    err "Could not update the agent to $want"; rm -f "$f"
  fi
}

removed() {
  log "This computer was removed from SentinelOS. Uninstalling the agent."
  [ -f "$ROOT/uninstall.sh" ] && nohup bash "$ROOT/uninstall.sh" >/dev/null 2>&1 &
  exit 0
}

# ---------- Main ----------
checkin() {
  local start inv=0 body="$TMP/checkin.json" out="$TMP/checkin-reply.json" last now
  start=$(date +%s)
  facts >"$TMP/facts.json" || return
  now=$(date +%s); last=$(cat "$ROOT/inventory-at" 2>/dev/null || echo 0)
  [ $((now - $(num "$last"))) -ge 3600 ] && inv=1
  [ -f "$ROOT/inventory-wanted" ] && inv=1
  {
    printf '{"agentVersion":"%s","facts":' "$AGENT_VERSION"; cat "$TMP/facts.json"
    printf ',"metrics":'; metrics
    if [ "$inv" = 1 ]; then
      printf ',"inventory":{"applications":[%s],"services":[%s],"processes":[%s],"events":[%s]},"posture":{}' "$(apps)" "$(services)" "$(processes)" "$(events)"
    fi
    printf ',"agentHealth":'; health "$(( ($(date +%s) - start) * 1000 ))"
    printf '}'
  } >"$body"
  post /api/agent/checkin "$body" "$out"
  case "$CODE" in
    200)
      [ "$inv" = 1 ] && { echo "$now" >"$ROOT/inventory-at"; rm -f "$ROOT/inventory-wanted"; }
      jbool inventoryWanted "$out" && touch "$ROOT/inventory-wanted"
      update_commands "$(jget commandsHash "$out")"
      [ "$(num "$(jnum pendingJobs "$out")")" != 0 ] && fetch_jobs
      update_servers "$out"
      self_update "$(jget latestAgentVersion "$out")"
      [ -z "${SENTINEL_NO_LISTEN:-}" ] && jbool listen "$out" && listen_for_jobs "$start"
      ;;
    410) removed ;;
    000) err "Could not reach SentinelOS at $(cfg SERVERS)" ;;
    *) err "Check-in failed (HTTP $CODE): $(head -c 300 "$out" 2>/dev/null)" ;;
  esac
}

# Until the next run (about a minute after this one started), wait for new scripts on an open
# connection, so they start within seconds instead of at the next check-in.
listen_for_jobs() {
  local until=$(($1 + 52)) left w="$TMP/wait.json" wo="$TMP/wait-out.json"
  while :; do
    left=$((until - $(date +%s)))
    [ "$left" -lt 2 ] && break
    [ "$left" -gt 25 ] && left=25
    printf '{"seconds":%s}' "$left" >"$w"
    post /api/agent/wait "$w" "$wo"
    [ "$CODE" = 200 ] || break
    [ "$(num "$(jnum pendingJobs "$wo")")" != 0 ] && fetch_jobs
  done
}

# Add new console addresses (a new IP or a VPN name) that the console reports. The pinned key stays the same.
update_servers() {
  local list cur new
  list=$(sed -n 's/.*"servers":\[\([^]]*\)\].*/\1/p' "$1" | tr -d '"' | tr ',' '\n' | grep -E '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$')
  [ -n "$list" ] || return 0
  cur=$(cfg SERVERS)
  new=$(printf '%s\n%s\n' "$(echo "$cur" | tr ',' '\n')" "$list" | awk 'NF && !seen[$0]++' | head -10 | paste -sd, -)
  [ "$new" = "$cur" ] && return 0
  sed "s#^SERVERS=.*#SERVERS=$new#" "$CONFIG" >"$CONFIG.new" && mv -f "$CONFIG.new" "$CONFIG"
}

enroll() {
  local token=$1 id out="$TMP/enroll-reply.json" body="$TMP/enroll.json" cred msg
  case "$token" in set_*) ;; *) echo "That isn't a SentinelOS enrolment code." >&2; exit 1 ;; esac
  id=$(cfg AGENT_ID)
  facts >"$TMP/facts.json"
  printf '{"token":"%s","agentId":"%s","agentVersion":"%s","facts":%s}' "$token" "$id" "$AGENT_VERSION" "$(cat "$TMP/facts.json")" >"$body"
  rm -f "$HEADERS"
  post /api/agent/enroll "$body" "$out"
  rm -f "$body"
  if [ "$CODE" != 201 ]; then
    msg=$(jget error "$out"); err "Enrolment failed (HTTP $CODE) $msg"; echo "Enrolment failed: ${msg:-HTTP $CODE}" >&2; exit 1
  fi
  cred=$(jget credential "$out")
  case "$cred" in sdc_*) ;; *) err "Enrolment reply had no credential"; exit 1 ;; esac
  printf 'authorization: Bearer %s\n' "$cred" >"$HEADERS"; chmod 600 "$HEADERS"
  rm -f "$out"
  log "Enrolled with $CUR"
}

mkdir -p "$TMP"
setup_tls
case "$1" in
  --enroll) enroll "$2" ;;
  --job) run_job "$2" "$(num "${3:-600}")" ;;
  --run | '')
    # One run at a time. A lock older than 10 minutes is from a run that died.
    if ! mkdir "$ROOT/run.lock" 2>/dev/null; then
      [ -n "$(find "$ROOT/run.lock" -maxdepth 0 -mmin +10 2>/dev/null)" ] || exit 0
      rm -rf "$ROOT/run.lock"; mkdir "$ROOT/run.lock" || exit 0
    fi
    trap 'rm -rf "$ROOT/run.lock"' EXIT
    [ -f "$HEADERS" ] || { err "Not enrolled. Run the install command from SentinelOS again."; exit 1; }
    checkin
    # Keep the log small.
    [ "$(wc -c <"$LOG" 2>/dev/null || echo 0)" -gt 1048576 ] && tail -2000 "$LOG" >"$LOG.old" && mv -f "$LOG.old" "$LOG"
    ;;
  *) echo "Usage: agent.sh --run | --enroll <token>" >&2; exit 2 ;;
esac
exit 0

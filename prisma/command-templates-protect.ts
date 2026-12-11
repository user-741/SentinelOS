/**
 * Protecting PCs: isolate a PC from the network, safe-browsing DNS, blocked websites, and
 * blocking apps with AppLocker (audit first, then enforce).
 *
 * Same rules as command-templates-more.ts: no PowerShell backticks or "${", Write-Error continues,
 * each script prints one JSON result: { result, summary, checks }.
 */
import type { TemplateSeed } from "./command-templates";

const RESULT = String.raw`function Out-Result([string]$Result, [string]$Summary, $Checks) {
  [pscustomobject]@{ result = $Result; summary = $Summary; checks = @($Checks) } | ConvertTo-Json -Depth 5 -Compress
}
function Test-Tcp([string]$HostName, [int]$Port) {
  $c = New-Object Net.Sockets.TcpClient
  try { $t = $c.BeginConnect($HostName, $Port, $null, $null); $ok = $t.AsyncWaitHandle.WaitOne(4000) -and $c.Connected; return [bool]$ok } catch { return $false } finally { $c.Close() }
}`;

const ISOLATION_FILE = String.raw`$isoFile = Join-Path $env:ProgramData 'SentinelOS\Agent\isolation.json'
$group = 'SentinelOS isolation'
$profileFields = @('Enabled', 'DefaultInboundAction', 'DefaultOutboundAction', 'AllowLocalFirewallRules', 'AllowLocalIPsecRules')`;

/** Undo isolation: remove our rules and put the local policy's firewall profile settings back. */
const RELEASE = String.raw`function Invoke-Release {
  Get-NetFirewallRule -PolicyStore localhost -Group $group -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue
  $saved = $null
  if (Test-Path $isoFile) { try { $saved = Get-Content $isoFile -Raw | ConvertFrom-Json } catch { } }
  foreach ($p in @('Domain', 'Private', 'Public')) {
    $args2 = @{ PolicyStore = 'localhost'; Profile = $p }
    foreach ($f in $profileFields) {
      $v = 'NotConfigured'
      if ($saved -and $saved.profiles -and $saved.profiles.$p -and $saved.profiles.$p.$f) { $v = [string]$saved.profiles.$p.$f }
      $args2[$f] = $v
    }
    Set-NetFirewallProfile @args2
  }
  Remove-Item $isoFile -Force -ErrorAction SilentlyContinue
}`;

const SITE_LIST = "^(none|([a-z0-9-]{1,63}\\.)+[a-z]{2,24}(,([a-z0-9-]{1,63}\\.)+[a-z]{2,24}){0,99})$";
const APP_LIST = "^[A-Za-z0-9 ._()-]{1,80}\\.exe(,[A-Za-z0-9 ._()-]{1,80}\\.exe){0,49}$";

export const PROTECT_TEMPLATES: TemplateSeed[] = [
  /* ---------- Isolation ---------- */
  {
    key: "isolate-device",
    name: "Isolate this PC from the network",
    description:
      "For a PC you think is infected or stolen. Blocks every connection in and out except to SentinelOS (and the DNS and DHCP it needs to find it), so you can still scan, collect information and release it. Uses Windows Firewall block rules, which other firewall rules on the PC can't override, and checks the internet really is blocked before saying it's done. Optionally releases itself after a number of hours.",
    script: String.raw`param([int]$Hours = 0)
$ErrorActionPreference = 'Stop'
${RESULT}
${ISOLATION_FILE}
${RELEASE}
try {
  $cfg = Get-Content (Join-Path $env:ProgramData 'SentinelOS\Agent\config.json') -Raw | ConvertFrom-Json
  $targets = @()
  foreach ($u in @($cfg.servers)) {
    try { $uri = [Uri][string]$u } catch { continue }
    $ips = @()
    if ($uri.Host -match '^\d{1,3}(\.\d{1,3}){3}$') { $ips = @($uri.Host) } else { try { $ips = @([Net.Dns]::GetHostAddresses($uri.Host) | Where-Object { $_.AddressFamily -eq 'InterNetwork' } | ForEach-Object { $_.IPAddressToString }) } catch { } }
    foreach ($ip in $ips) { $targets += [pscustomobject]@{ ip = $ip; port = $uri.Port } }
  }
  $consoleIps = @($targets | ForEach-Object { $_.ip } | Select-Object -Unique)
  if (-not $consoleIps.Count) { Write-Error -ErrorAction Continue -Message 'Could not work out the address of SentinelOS, so isolating would cut this PC off from it too. Nothing was changed.'; exit 1 }
  $dns = @(Get-DnsClientServerAddress -AddressFamily IPv4 | ForEach-Object { $_.ServerAddresses } | Where-Object { $_ -and $_ -notmatch '^127\.' } | Select-Object -Unique)
  # Remember the local policy's firewall settings, so releasing puts them back exactly.
  if (-not (Test-Path $isoFile)) {
    $profiles = @{}
    foreach ($p in @(Get-NetFirewallProfile -PolicyStore localhost)) {
      $o = @{}
      foreach ($f in $profileFields) { $o[$f] = [string]$p.$f }
      $profiles[[string]$p.Name] = $o
    }
    $until = $null
    if ($Hours -gt 0) { $until = (Get-Date).ToUniversalTime().AddHours($Hours).ToString('o') }
    @{ since = (Get-Date).ToUniversalTime().ToString('o'); until = $until; console = $consoleIps; profiles = $profiles } | ConvertTo-Json -Depth 5 | Set-Content -Path $isoFile -Encoding UTF8
  }
  Get-NetFirewallRule -PolicyStore localhost -Group $group -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue
  # Block rules always win over allow rules in Windows Firewall, whatever other rules the PC has
  # (apps and home PCs often carry broad outbound allow rules). So isolation is a set of block rules
  # covering every address except SentinelOS, the DNS servers, DHCP and this PC itself.
  $toNum = { param($ip) $b = [Net.IPAddress]::Parse($ip).GetAddressBytes(); [int64]$b[0] * 16777216 + [int64]$b[1] * 65536 + [int64]$b[2] * 256 + [int64]$b[3] }
  $toIp = { param([int64]$n) '{0}.{1}.{2}.{3}' -f (($n -shr 24) -band 255), (($n -shr 16) -band 255), (($n -shr 8) -band 255), ($n -band 255) }
  $except = {
    param([string[]]$keep)
    $spans = @(@{ a = [int64]2130706432; b = [int64]2147483647 })
    foreach ($k in $keep) { $n = & $toNum $k; $spans += @{ a = $n; b = $n } }
    $spans = @($spans | Sort-Object { $_.a })
    $out = @(); $start = [int64]0
    foreach ($sp in $spans) {
      if ($sp.a -gt $start) { $out += ((& $toIp $start) + '-' + (& $toIp ($sp.a - 1))) }
      if ($sp.b + 1 -gt $start) { $start = $sp.b + 1 }
    }
    if ($start -le 4294967295) { $out += ((& $toIp $start) + '-255.255.255.255') }
    $out + @('::-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff')
  }
  $dnsOnly = @($dns | Where-Object { $consoleIps -notcontains $_ })
  $rule = @{ PolicyStore = 'localhost'; Group = $group; Action = 'Block' }
  New-NetFirewallRule @rule -DisplayName 'SentinelOS isolation: block TCP out' -Direction Outbound -Protocol TCP -RemoteAddress (& $except ($consoleIps + $dns)) | Out-Null
  if ($dnsOnly.Count) { New-NetFirewallRule @rule -DisplayName 'SentinelOS isolation: block TCP to DNS servers except DNS' -Direction Outbound -Protocol TCP -RemoteAddress $dnsOnly -RemotePort '1-52', '54-65535' | Out-Null }
  New-NetFirewallRule @rule -DisplayName 'SentinelOS isolation: block UDP out' -Direction Outbound -Protocol UDP -RemoteAddress (& $except $dns) -RemotePort '1-66', '68-65535' | Out-Null
  if ($dns.Count) { New-NetFirewallRule @rule -DisplayName 'SentinelOS isolation: block UDP to DNS servers except DNS' -Direction Outbound -Protocol UDP -RemoteAddress $dns -RemotePort '1-52', '54-66', '68-65535' | Out-Null }
  New-NetFirewallRule @rule -DisplayName 'SentinelOS isolation: block ping out' -Direction Outbound -Protocol ICMPv4 | Out-Null
  New-NetFirewallRule @rule -DisplayName 'SentinelOS isolation: block ICMPv6 out' -Direction Outbound -Protocol ICMPv6 | Out-Null
  New-NetFirewallRule @rule -DisplayName 'SentinelOS isolation: block TCP in' -Direction Inbound -Protocol TCP -RemoteAddress (& $except $consoleIps) | Out-Null
  New-NetFirewallRule @rule -DisplayName 'SentinelOS isolation: block UDP in' -Direction Inbound -Protocol UDP -LocalPort '1-67', '69-65535' | Out-Null
  New-NetFirewallRule @rule -DisplayName 'SentinelOS isolation: block ping in' -Direction Inbound -Protocol ICMPv4 | Out-Null
  # Also block by default in the policy, so anything without a rule is stopped too.
  Set-NetFirewallProfile -PolicyStore localhost -Profile Domain, Private, Public -Enabled True -DefaultInboundAction Block -DefaultOutboundAction Block -AllowLocalFirewallRules False -AllowLocalIPsecRules False
  # Windows can take a few seconds to apply policy. Check until it has.
  $t = $targets | Select-Object -First 1
  $internet = $true
  for ($i = 0; $i -lt 6 -and $internet; $i++) {
    Start-Sleep -Seconds 3
    $internet = (Test-Tcp '1.1.1.1' 443) -or (Test-Tcp '8.8.8.8' 443)
  }
  $reach = Test-Tcp $t.ip $t.port
  $checks = @(
    [pscustomobject]@{ name = 'Can still reach SentinelOS'; before = $true; after = $reach; ok = $reach },
    [pscustomobject]@{ name = 'Internet blocked'; before = $false; after = (-not $internet); ok = (-not $internet) }
  )
  if (-not $reach) {
    Invoke-Release
    Out-Result 'not_fixed' 'Isolating cut this PC off from SentinelOS, so it was undone straight away. Nothing is blocked.' $checks
    exit 1
  }
  if ($internet) {
    Out-Result 'not_fixed' 'Isolation is switched on, but this PC can still reach the internet, so it is not safely isolated. Another firewall or security product may be overriding Windows Firewall. Release it, then disconnect the PC from the network by hand.' $checks
    exit 1
  }
  $note = ''
  if ($Hours -gt 0) { $note = ' It releases itself after ' + $Hours + ' hours.' }
  Out-Result 'done' ('Isolated. Only SentinelOS can reach this PC.' + $note + ' Release it from the PC''s page.') $checks
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Isolation failed: ' + $_.Exception.Message); exit 1 }`,
    parameters: [{ name: "Hours", type: "int", min: 0, max: 168, required: false, description: "Release automatically after this many hours (0 = only when you release it)" }],
    risk: "DESTRUCTIVE",
    timeoutSec: 120,
    requiresConfirmation: true,
  },
  {
    key: "release-isolation",
    name: "Release this PC from isolation",
    description: "Removes the isolation rules and puts the firewall settings back as they were. The PC can use the network again.",
    script: String.raw`$ErrorActionPreference = 'Stop'
${RESULT}
${ISOLATION_FILE}
${RELEASE}
try {
  $was = [bool](@(Get-NetFirewallRule -PolicyStore localhost -Group $group -ErrorAction SilentlyContinue).Count) -or (Test-Path $isoFile)
  Invoke-Release
  Start-Sleep -Seconds 2
  $internet = Test-Tcp '1.1.1.1' 443
  $checks = @([pscustomobject]@{ name = 'Can reach the internet'; before = (-not $was); after = $internet; ok = $internet })
  if (-not $was) { Out-Result 'no_problem' 'This PC was not isolated.' $checks }
  elseif ($internet) { Out-Result 'fixed' 'Released. The PC can use the network again.' $checks }
  else { Out-Result 'done' 'Released. The isolation rules are gone, but the internet test did not connect: check the PC''s network.' $checks }
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Release failed: ' + $_.Exception.Message); exit 1 }`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 60,
    requiresConfirmation: true,
  },

  /* ---------- Web filtering ---------- */
  {
    key: "set-safe-dns",
    name: "Safe browsing DNS",
    description:
      "Points this PC's network adapters at Cloudflare's free filtering DNS: 'security' blocks known malware and phishing sites, 'family' also blocks adult sites, 'off' goes back to the network's own DNS. Not for domain-joined PCs (they need your domain's DNS): set filtering on your DNS server instead. Names of devices on your local network may stop resolving if your router provided them.",
    script: String.raw`param([string]$Level)
$ErrorActionPreference = 'Stop'
${RESULT}
try {
  $cs = Get-CimInstance Win32_ComputerSystem
  if ($cs.PartOfDomain -and $Level -ne 'off') { Write-Error -ErrorAction Continue -Message ('This PC is joined to ' + $cs.Domain + ' and must keep using its domain DNS, or sign-in and file shares break. Set up filtering on your DNS server instead. Nothing was changed.'); exit 2 }
  $servers = @{ security = @('1.1.1.2', '1.0.0.2'); family = @('1.1.1.3', '1.0.0.3') }
  $adapters = @(Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' })
  if (-not $adapters.Count) { Write-Error -ErrorAction Continue -Message 'No connected network adapter.'; exit 1 }
  foreach ($a in $adapters) {
    if ($Level -eq 'off') { Set-DnsClientServerAddress -InterfaceIndex $a.ifIndex -ResetServerAddresses }
    else { Set-DnsClientServerAddress -InterfaceIndex $a.ifIndex -ServerAddresses $servers[$Level] }
  }
  Clear-DnsClientCache
  Start-Sleep -Seconds 2
  $resolves = $true
  try { [void](Resolve-DnsName -Name 'www.microsoft.com' -DnsOnly -QuickTimeout -ErrorAction Stop) } catch { $resolves = $false }
  $now = @($adapters | ForEach-Object { (Get-DnsClientServerAddress -InterfaceIndex $_.ifIndex -AddressFamily IPv4).ServerAddresses } | Select-Object -Unique) -join ', '
  $checks = @(
    [pscustomobject]@{ name = 'DNS servers'; before = ''; after = $now; ok = $true },
    [pscustomobject]@{ name = 'Websites still resolve'; before = $true; after = $resolves; ok = $resolves }
  )
  if (-not $resolves) { Out-Result 'not_fixed' 'DNS was changed but names no longer resolve. Run this again with off to undo it.' $checks; exit 1 }
  $what = @{ security = 'Known malware and phishing sites are now blocked.'; family = 'Malware, phishing and adult sites are now blocked.'; off = 'This PC uses its network''s own DNS again.' }
  Out-Result 'done' $what[$Level] $checks
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Changing DNS failed: ' + $_.Exception.Message); exit 1 }`,
    parameters: [{ name: "Level", type: "enum", values: ["security", "family", "off"], required: true, description: "What to block" }],
    risk: "DISRUPTIVE",
    timeoutSec: 60,
    requiresConfirmation: true,
  },
  {
    key: "block-websites",
    name: "Block websites",
    description: "Blocks the websites you list on this PC (and their www. address) using the Windows hosts file, in a section SentinelOS manages, and switches off browser secure DNS in Chrome, Edge, Brave and Firefox so they can't get around it. Browsers that are already open need closing and opening again. The list replaces the previous one; 'none' removes all of them.",
    script: String.raw`param([string]$Sites)
$ErrorActionPreference = 'Stop'
${RESULT}
try {
  $file = Join-Path $env:SystemRoot 'System32\drivers\etc\hosts'
  $start = '# SentinelOS blocked websites: start (managed by SentinelOS, edits here are replaced)'
  $end = '# SentinelOS blocked websites: end'
  $lines = @()
  if (Test-Path $file) { $lines = @(Get-Content -Path $file -Encoding ASCII) }
  $keep = @(); $inside = $false
  foreach ($l in $lines) {
    if ($l -eq $start) { $inside = $true; continue }
    if ($l -eq $end) { $inside = $false; continue }
    if (-not $inside) { $keep += $l }
  }
  $list = @()
  if ($Sites -ne 'none') { $list = @($Sites.Split(',') | ForEach-Object { $_.Trim().ToLower() } | Where-Object { $_ } | Select-Object -Unique) }
  $out = @($keep)
  if ($list.Count) {
    $out += $start
    foreach ($s in $list) { $out += ('0.0.0.0 ' + $s); if (-not $s.StartsWith('www.')) { $out += ('0.0.0.0 www.' + $s) } }
    $out += $end
  }
  Set-Content -Path $file -Value $out -Encoding ASCII
  Clear-DnsClientCache
  # Browsers with their own secure DNS (DNS over HTTPS) skip the hosts file. While sites are
  # blocked, switch it off through each browser's policy. Only values SentinelOS set are removed later.
  $mark = 'HKLM:\SOFTWARE\SentinelOS\WebBlock'
  $policies = @(
    @{ name = 'Chrome'; path = 'HKLM:\SOFTWARE\Policies\Google\Chrome'; value = 'DnsOverHttpsMode'; data = 'off'; kind = 'String' },
    @{ name = 'Edge'; path = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge'; value = 'DnsOverHttpsMode'; data = 'off'; kind = 'String' },
    @{ name = 'Brave'; path = 'HKLM:\SOFTWARE\Policies\BraveSoftware\Brave'; value = 'DnsOverHttpsMode'; data = 'off'; kind = 'String' },
    @{ name = 'Firefox'; path = 'HKLM:\SOFTWARE\Policies\Mozilla\Firefox\DNSOverHTTPS'; value = 'Enabled'; data = 0; kind = 'DWord' }
  )
  $set = @()
  if ($list.Count) {
    if (-not (Test-Path $mark)) { New-Item -Path $mark -Force | Out-Null }
    foreach ($pol in $policies) {
      if (-not (Test-Path $pol.path)) { New-Item -Path $pol.path -Force | Out-Null }
      $had = (Get-ItemProperty -Path $pol.path -Name $pol.value -ErrorAction SilentlyContinue) -ne $null
      $ours = (Get-ItemProperty -Path $mark -Name $pol.name -ErrorAction SilentlyContinue) -ne $null
      if (-not $had -or $ours) {
        New-ItemProperty -Path $pol.path -Name $pol.value -Value $pol.data -PropertyType $pol.kind -Force | Out-Null
        New-ItemProperty -Path $mark -Name $pol.name -Value 1 -PropertyType DWord -Force | Out-Null
        $set += $pol.name
      }
    }
  } elseif (Test-Path $mark) {
    foreach ($pol in $policies) {
      if ((Get-ItemProperty -Path $mark -Name $pol.name -ErrorAction SilentlyContinue) -ne $null) {
        Remove-ItemProperty -Path $pol.path -Name $pol.value -ErrorAction SilentlyContinue
      }
    }
    Remove-Item -Path $mark -Recurse -Force -ErrorAction SilentlyContinue
  }
  $checks = @()
  foreach ($s in ($list | Select-Object -First 5)) {
    $blocked = $false
    try { $r = Resolve-DnsName -Name $s -ErrorAction Stop | Where-Object { $_.IPAddress } | Select-Object -First 1; $blocked = ($r.IPAddress -eq '0.0.0.0') } catch { $blocked = $true }
    $checks += [pscustomobject]@{ name = ('Blocked: ' + $s); before = ''; after = $blocked; ok = $blocked }
  }
  if ($set.Count) { $checks += [pscustomobject]@{ name = ('Secure DNS switched off so browsers use the block: ' + ($set -join ', ')); before = ''; after = $true; ok = $true } }
  if (-not $list.Count) { Out-Result 'done' 'No websites are blocked by SentinelOS on this PC now. Browser secure DNS settings SentinelOS changed are back to normal.' $checks }
  else { Out-Result 'done' ('Blocked ' + $list.Count + ' website' + $(if ($list.Count -eq 1) { '' } else { 's' }) + ': ' + ($list -join ', ') + '. Browsers that are already open keep working sites until they are closed and opened again.') $checks }
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Could not change the hosts file: ' + $_.Exception.Message); exit 1 }`,
    parameters: [{ name: "Sites", type: "string", pattern: SITE_LIST, required: true, description: "Websites, separated by commas (like example.com,games.example), or none to remove all" }],
    risk: "DISRUPTIVE",
    timeoutSec: 60,
    requiresConfirmation: true,
  },

  /* ---------- App blocking (AppLocker) ---------- */
  {
    key: "app-block-set",
    name: "Block apps (AppLocker)",
    description:
      "Blocks the programs you list by their original file name, even if renamed, using Windows AppLocker. Everything else keeps running. Start in 'audit' to only record what would be blocked, check the report, then switch to 'enforce'. Matches signed programs; unsigned ones aren't matched. Replaces the previous list. Won't replace an AppLocker policy someone else set on this PC.",
    script: String.raw`param([string]$Apps, [string]$Mode)
$ErrorActionPreference = 'Stop'
${RESULT}
try {
  $current = [xml](Get-AppLockerPolicy -Local -Xml)
  $foreign = @($current.SelectNodes('//*[@Name]') | Where-Object { $_.LocalName -like '*Rule' -and -not ([string]$_.Name).StartsWith('SentinelOS:') })
  if ($foreign.Count) { Write-Error -ErrorAction Continue -Message ('This PC already has ' + $foreign.Count + ' AppLocker rules that SentinelOS did not create. Nothing was changed, so they keep working.'); exit 2 }
  $names = @($Apps.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -Unique)
  $enf = 'AuditOnly'
  if ($Mode -eq 'enforce') { $enf = 'Enabled' }
  $rules = '<FilePathRule Id="' + [guid]::NewGuid() + '" Name="SentinelOS: allow everything else" Description="Only the apps below are blocked." UserOrGroupSid="S-1-1-0" Action="Allow"><Conditions><FilePathCondition Path="*" /></Conditions></FilePathRule>'
  foreach ($n in $names) {
    $bin = [Security.SecurityElement]::Escape($n.ToUpper())
    $rules += '<FilePublisherRule Id="' + [guid]::NewGuid() + '" Name="SentinelOS: block ' + [Security.SecurityElement]::Escape($n) + '" Description="Blocked from SentinelOS" UserOrGroupSid="S-1-1-0" Action="Deny"><Conditions><FilePublisherCondition PublisherName="*" ProductName="*" BinaryName="' + $bin + '"><BinaryVersionRange LowSection="*" HighSection="*" /></FilePublisherCondition></Conditions></FilePublisherRule>'
  }
  $xml = '<AppLockerPolicy Version="1"><RuleCollection Type="Exe" EnforcementMode="' + $enf + '">' + $rules + '</RuleCollection></AppLockerPolicy>'
  $tmp = Join-Path $env:TEMP ('sentinelos-applocker-' + [guid]::NewGuid() + '.xml')
  Set-Content -Path $tmp -Value $xml -Encoding UTF8
  Set-AppLockerPolicy -XmlPolicy $tmp
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  # AppLocker only works while the Application Identity service runs.
  & sc.exe config AppIDSvc start= auto | Out-Null
  Start-Service -Name AppIDSvc -ErrorAction SilentlyContinue
  $svc = (Get-Service -Name AppIDSvc).Status -eq 'Running'
  $eff = [xml](Get-AppLockerPolicy -Effective -Xml)
  $have = @($eff.SelectNodes('//*[@Name]') | Where-Object { ([string]$_.Name).StartsWith('SentinelOS: block') }).Count
  $checks = @(
    [pscustomobject]@{ name = 'Rules in effect'; before = ''; after = $have; ok = ($have -eq $names.Count) },
    [pscustomobject]@{ name = 'Application Identity service running'; before = ''; after = $svc; ok = $svc }
  )
  $what = 'Recording (not blocking) '
  if ($Mode -eq 'enforce') { $what = 'Blocking ' }
  Out-Result 'done' ($what + ($names -join ', ') + '. Other apps are not affected.') $checks
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Setting AppLocker failed: ' + $_.Exception.Message); exit 1 }`,
    parameters: [
      { name: "Apps", type: "string", pattern: APP_LIST, required: true, description: "Program file names, separated by commas (like anydesk.exe,teamviewer.exe)" },
      { name: "Mode", type: "enum", values: ["audit", "enforce"], required: true, description: "audit records only; enforce blocks" },
    ],
    risk: "DISRUPTIVE",
    timeoutSec: 90,
    requiresConfirmation: true,
  },
  {
    key: "app-block-report",
    name: "App blocking report",
    description: "Lists the programs AppLocker blocked, or would have blocked in audit mode, in the last 7 days.",
    script: String.raw`$ErrorActionPreference = 'Stop'
${RESULT}
try {
  $since = (Get-Date).AddDays(-7)
  $events = @(Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-AppLocker/EXE and DLL'; Id = 8003, 8004; StartTime = $since } -MaxEvents 500 -ErrorAction SilentlyContinue)
  $counts = @{}
  foreach ($e in $events) {
    $file = ''
    try { $file = Split-Path -Leaf ([string]([xml]$e.ToXml()).Event.UserData.RuleAndFileData.FilePath) } catch { }
    if (-not $file) { $file = 'unknown' }
    $key = $file + '|' + $(if ($e.Id -eq 8004) { 'blocked' } else { 'would be blocked' })
    if ($counts.ContainsKey($key)) { $counts[$key]++ } else { $counts[$key] = 1 }
  }
  $checks = @($counts.Keys | Sort-Object | ForEach-Object { $p = $_.Split('|'); [pscustomobject]@{ name = $p[0]; before = $p[1]; after = [string]$counts[$_] + ' times'; ok = ($p[1] -eq 'blocked') } })
  if (-not $events.Count) { Out-Result 'no_problem' 'Nothing was blocked or would have been blocked in the last 7 days.' $checks }
  else { Out-Result 'done' ([string]$events.Count + ' blocks in the last 7 days (' + $counts.Count + ' programs). Blocked means enforced; would be blocked is audit mode.') $checks }
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Could not read the AppLocker log: ' + $_.Exception.Message); exit 1 }`,
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 60,
    requiresConfirmation: false,
  },
  {
    key: "app-block-clear",
    name: "Stop blocking apps",
    description: "Removes the AppLocker rules SentinelOS added. Leaves alone any rules someone else set.",
    script: String.raw`$ErrorActionPreference = 'Stop'
${RESULT}
try {
  $current = [xml](Get-AppLockerPolicy -Local -Xml)
  $foreign = @($current.SelectNodes('//*[@Name]') | Where-Object { $_.LocalName -like '*Rule' -and -not ([string]$_.Name).StartsWith('SentinelOS:') })
  if ($foreign.Count) { Write-Error -ErrorAction Continue -Message 'This PC has AppLocker rules that SentinelOS did not create, so the policy was left as it is. Remove the SentinelOS rules in the Local Security Policy tool.'; exit 2 }
  $tmp = Join-Path $env:TEMP ('sentinelos-applocker-' + [guid]::NewGuid() + '.xml')
  Set-Content -Path $tmp -Value '<AppLockerPolicy Version="1" />' -Encoding UTF8
  Set-AppLockerPolicy -XmlPolicy $tmp
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  $left = @(([xml](Get-AppLockerPolicy -Local -Xml)).SelectNodes('//*[@Name]') | Where-Object { ([string]$_.Name).StartsWith('SentinelOS:') }).Count
  Out-Result 'done' 'Apps are no longer blocked by SentinelOS on this PC.' @([pscustomobject]@{ name = 'SentinelOS rules left'; before = ''; after = $left; ok = ($left -eq 0) })
  exit 0
} catch { Write-Error -ErrorAction Continue -Message ('Could not change AppLocker: ' + $_.Exception.Message); exit 1 }`,
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 60,
    requiresConfirmation: true,
  },
];

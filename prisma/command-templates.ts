/**
 * The PowerShell allowlist. Only these scripts can ever be executed on endpoints (Phase 4).
 *
 * Safety model:
 *  - Scripts are fixed text stored server-side and signed/verified by the agent.
 *  - User input only reaches a script through typed `param()` values that are validated
 *    against `parameters` (regex, enum or integer range) on the server AND re-validated
 *    by the agent. Input is never concatenated into script text.
 *  - DISRUPTIVE / DESTRUCTIVE templates require an explicit confirmation step.
 */
export type ParamSpec =
  | { name: string; type: "string"; pattern: string; required: boolean; description: string }
  | { name: string; type: "int"; min: number; max: number; required: boolean; description: string }
  | { name: string; type: "enum"; values: string[]; required: boolean; description: string };

export type TemplateSeed = {
  key: string;
  name: string;
  description: string;
  script: string;
  parameters: ParamSpec[];
  risk: "READ_ONLY" | "DISRUPTIVE" | "DESTRUCTIVE";
  timeoutSec: number;
  requiresConfirmation: boolean;
  /** windows (default), linux, macos. Mac and Linux scripts are bash. */
  platforms?: string[];
};

export const COMMAND_TEMPLATES: TemplateSeed[] = [
  {
    key: "get-computer-info",
    name: "Get computer information",
    description: "Hostname, OS, build, manufacturer, model, memory and last boot time.",
    script:
      "$c = Get-ComputerInfo -Property CsName,OsName,OsVersion,OsBuildNumber,CsManufacturer,CsModel,CsTotalPhysicalMemory,OsLastBootUpTime; [pscustomobject]@{ Name = $c.CsName; Windows = $c.OsName; Version = $c.OsVersion; Build = $c.OsBuildNumber; Manufacturer = $c.CsManufacturer; Model = $c.CsModel; MemoryGB = [math]::Round($c.CsTotalPhysicalMemory / 1GB, 1); LastStarted = $c.OsLastBootUpTime.ToString('d MMM yyyy, h:mm tt') } | ConvertTo-Json",
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 60,
    requiresConfirmation: false,
  },
  {
    key: "get-disk-space",
    name: "Get disk space",
    description: "Size and free space of every fixed volume.",
    script:
      "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Select-Object DeviceID,VolumeName,@{n='SizeGB';e={[math]::Round($_.Size/1GB,1)}},@{n='FreeGB';e={[math]::Round($_.FreeSpace/1GB,1)}},@{n='FreePercent';e={[math]::Round(100*$_.FreeSpace/$_.Size,1)}} | ConvertTo-Json",
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 30,
    requiresConfirmation: false,
  },
  {
    key: "get-processes",
    name: "Get running processes",
    description: "Top 30 processes by CPU time with memory usage.",
    script:
      "Get-Process | Sort-Object CPU -Descending | Select-Object -First 30 Id,ProcessName,@{n='CpuSeconds';e={[math]::Round($_.CPU,1)}},@{n='WorkingSetMB';e={[math]::Round($_.WorkingSet64/1MB,1)}} | ConvertTo-Json",
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 30,
    requiresConfirmation: false,
  },
  {
    key: "get-services",
    name: "Get Windows services",
    description: "Name, display name, status and start type of every service.",
    script: "Get-Service | Select-Object Name,DisplayName,@{n='Status';e={$_.Status.ToString()}},@{n='StartType';e={$_.StartType.ToString()}} | ConvertTo-Json",
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 30,
    requiresConfirmation: false,
  },
  {
    key: "get-network-config",
    name: "Get network configuration",
    description: "IP addresses, gateways and DNS servers per interface.",
    script:
      "Get-NetIPConfiguration | Select-Object InterfaceAlias,@{n='IPv4';e={$_.IPv4Address.IPAddress}},@{n='Gateway';e={$_.IPv4DefaultGateway.NextHop}},@{n='DNS';e={$_.DNSServer.ServerAddresses}} | ConvertTo-Json -Depth 3",
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 30,
    requiresConfirmation: false,
  },
  {
    key: "test-dns",
    name: "Test DNS resolution",
    description: "Resolves a hostname using the device's configured DNS servers.",
    script: "param([Parameter(Mandatory)][string]$Hostname)\nResolve-DnsName -Name $Hostname -ErrorAction Stop | Select-Object Name,Type,IPAddress,NameHost | ConvertTo-Json",
    parameters: [{ name: "Hostname", type: "string", pattern: "^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9-]{0,62})(\\.[A-Za-z0-9]([A-Za-z0-9-]{0,62}))*$", required: true, description: "Hostname to resolve" }],
    risk: "READ_ONLY",
    timeoutSec: 30,
    requiresConfirmation: false,
  },
  {
    key: "test-connectivity",
    name: "Test network connectivity",
    description: "Ping and TCP port check from the device to a target.",
    script:
      "param([Parameter(Mandatory)][string]$Target,[Parameter(Mandatory)][int]$Port)\nTest-NetConnection -ComputerName $Target -Port $Port -WarningAction SilentlyContinue | Select-Object ComputerName,@{n='RemoteAddress';e={$_.RemoteAddress.ToString()}},RemotePort,PingSucceeded,TcpTestSucceeded | ConvertTo-Json",
    parameters: [
      { name: "Target", type: "string", pattern: "^[A-Za-z0-9.:-]{1,253}$", required: true, description: "Hostname or IP address" },
      { name: "Port", type: "int", min: 1, max: 65535, required: true, description: "TCP port" },
    ],
    risk: "READ_ONLY",
    timeoutSec: 60,
    requiresConfirmation: false,
  },
  {
    key: "get-installed-software",
    name: "Get installed software",
    description: "Installed applications from the 64-bit and 32-bit uninstall registry keys.",
    script:
      "$paths='HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'\nGet-ItemProperty $paths -ErrorAction SilentlyContinue | Where-Object DisplayName | Select-Object DisplayName,DisplayVersion,Publisher,InstallDate | Sort-Object DisplayName -Unique | ConvertTo-Json",
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 60,
    requiresConfirmation: false,
  },
  {
    key: "get-uptime",
    name: "Get system uptime",
    description: "Last boot time and uptime in hours.",
    script: "$os=Get-CimInstance Win32_OperatingSystem\n[pscustomobject]@{LastBoot=$os.LastBootUpTime;UptimeHours=[math]::Round(((Get-Date)-$os.LastBootUpTime).TotalHours,1)} | ConvertTo-Json",
    parameters: [],
    risk: "READ_ONLY",
    timeoutSec: 20,
    requiresConfirmation: false,
  },
  {
    key: "get-event-logs",
    name: "Collect Windows event logs",
    description: "Most recent entries from the System or Application log.",
    script:
      "param([Parameter(Mandatory)][ValidateSet('System','Application')][string]$LogName,[Parameter(Mandatory)][ValidateRange(1,200)][int]$Count)\nGet-WinEvent -LogName $LogName -MaxEvents $Count | Select-Object TimeCreated,Id,LevelDisplayName,ProviderName,Message | ConvertTo-Json",
    parameters: [
      { name: "LogName", type: "enum", values: ["System", "Application"], required: true, description: "Event log" },
      { name: "Count", type: "int", min: 1, max: 200, required: true, description: "Number of entries" },
    ],
    risk: "READ_ONLY",
    timeoutSec: 60,
    requiresConfirmation: false,
  },
  {
    key: "restart-service",
    name: "Restart a Windows service",
    description: "Restarts one Windows service by its service name (for example Spooler), then shows its status.",
    script: "param([Parameter(Mandatory)][string]$ServiceName)\nRestart-Service -Name $ServiceName -ErrorAction Stop\nGet-Service -Name $ServiceName | Select-Object Name,@{n='Status';e={$_.Status.ToString()}} | ConvertTo-Json",
    parameters: [{ name: "ServiceName", type: "string", pattern: "^[A-Za-z0-9_.-]{1,80}$", required: true, description: "Service name (not display name)" }],
    risk: "DISRUPTIVE",
    timeoutSec: 90,
    requiresConfirmation: true,
  },
  {
    key: "restart-computer",
    name: "Restart device",
    description: "Restarts the computer after a 60-second warning shown to the signed-in user.",
    script: "shutdown.exe /r /t 60 /c \"SentinelOS: your IT team is restarting this computer in 60 seconds. Please save your work.\"",
    parameters: [],
    risk: "DISRUPTIVE",
    timeoutSec: 20,
    requiresConfirmation: true,
  },
];

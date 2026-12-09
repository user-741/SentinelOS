/**
 * Shared definitions for the demonstration environment.
 * Every simulated record is flagged isSimulated=true and every simulated device's
 * agentDeviceId starts with "demo-", so they can never be confused with real endpoints.
 */
export type Profile = "normal" | "busy" | "highcpu" | "highmem" | "lowdisk" | "offline" | "stale" | "maintenance";

export type DemoDevice = {
  n: number;
  hostname: string;
  profile: Profile;
  os: [name: string, version: string, build: string];
  maker: [manufacturer: string, model: string];
  cpu: [model: string, cores: number];
  ramGb: number;
  diskGb: number;
  owner: number | null;
  group: string;
  tags: string[];
};

export const OS = {
  w11_24h2: ["Windows 11 Pro", "24H2", "26100.2605"],
  w11_23h2: ["Windows 11 Enterprise", "23H2", "22631.4602"],
  w10_22h2: ["Windows 10 Pro", "22H2", "19045.5247"],
  srv2022: ["Windows Server 2022 Standard", "21H2", "20348.2966"],
  srv2019: ["Windows Server 2019 Standard", "1809", "17763.6659"],
} as const satisfies Record<string, [string, string, string]>;

export const DEMO_DEVICES: DemoDevice[] = [
  { n: 1, hostname: "FIN-LT-0142", profile: "normal", os: [...OS.w11_24h2], maker: ["Dell Inc.", "Latitude 7440"], cpu: ["Intel Core i7-1365U", 12], ramGb: 16, diskGb: 512, owner: 0, group: "Finance", tags: ["laptop"] },
  { n: 2, hostname: "FIN-LT-0157", profile: "highcpu", os: [...OS.w11_23h2], maker: ["Lenovo", "ThinkPad T14 Gen 4"], cpu: ["Intel Core i5-1345U", 12], ramGb: 16, diskGb: 512, owner: 1, group: "Finance", tags: ["laptop"] },
  { n: 3, hostname: "ENG-WS-0021", profile: "busy", os: [...OS.w11_24h2], maker: ["HP", "Z2 Tower G9"], cpu: ["Intel Core i9-13900K", 32], ramGb: 64, diskGb: 2048, owner: 2, group: "Engineering", tags: ["workstation", "cad"] },
  { n: 4, hostname: "ENG-LT-0088", profile: "highmem", os: [...OS.w11_23h2], maker: ["Dell Inc.", "Precision 5680"], cpu: ["Intel Core i7-13800H", 20], ramGb: 32, diskGb: 1024, owner: 3, group: "Engineering", tags: ["laptop"] },
  { n: 5, hostname: "ENG-LT-0091", profile: "normal", os: [...OS.w10_22h2], maker: ["Lenovo", "ThinkPad X1 Carbon Gen 10"], cpu: ["Intel Core i7-1265U", 12], ramGb: 16, diskGb: 512, owner: 4, group: "Engineering", tags: ["laptop", "win10-eol"] },
  { n: 6, hostname: "REC-PC-0003", profile: "lowdisk", os: [...OS.w10_22h2], maker: ["HP", "EliteDesk 800 G6"], cpu: ["Intel Core i5-10500", 12], ramGb: 8, diskGb: 256, owner: 5, group: "Reception", tags: ["desktop", "win10-eol"] },
  { n: 7, hostname: "REC-PC-0004", profile: "offline", os: [...OS.w10_22h2], maker: ["HP", "EliteDesk 800 G6"], cpu: ["Intel Core i5-10500", 12], ramGb: 8, diskGb: 256, owner: 6, group: "Reception", tags: ["desktop", "win10-eol"] },
  { n: 8, hostname: "HR-LT-0033", profile: "normal", os: [...OS.w11_24h2], maker: ["Microsoft Corporation", "Surface Laptop 6"], cpu: ["Intel Core Ultra 5 135H", 14], ramGb: 16, diskGb: 256, owner: 7, group: "Human Resources", tags: ["laptop"] },
  { n: 9, hostname: "HR-LT-0034", profile: "stale", os: [...OS.w11_24h2], maker: ["Microsoft Corporation", "Surface Laptop 6"], cpu: ["Intel Core Ultra 5 135H", 14], ramGb: 16, diskGb: 256, owner: 8, group: "Human Resources", tags: ["laptop", "remote-worker"] },
  { n: 10, hostname: "MKT-LT-0012", profile: "maintenance", os: [...OS.w11_23h2], maker: ["Apple Inc.", "Boot Camp MacBook Pro"], cpu: ["Intel Core i9-9980HK", 16], ramGb: 32, diskGb: 1024, owner: 9, group: "Marketing", tags: ["laptop"] },
  { n: 11, hostname: "SRV-FS-01", profile: "normal", os: [...OS.srv2022], maker: ["Dell Inc.", "PowerEdge R650"], cpu: ["Intel Xeon Silver 4314", 32], ramGb: 128, diskGb: 8192, owner: null, group: "Servers", tags: ["server", "file-server"] },
  { n: 12, hostname: "SRV-PRINT-01", profile: "normal", os: [...OS.srv2019], maker: ["VMware, Inc.", "VMware Virtual Platform"], cpu: ["Intel Xeon Gold 6230 (vCPU)", 4], ramGb: 8, diskGb: 100, owner: null, group: "Servers", tags: ["server", "virtual"] },
  { n: 13, hostname: "SRV-APP-02", profile: "highcpu", os: [...OS.srv2022], maker: ["Microsoft Corporation", "Virtual Machine"], cpu: ["AMD EPYC 7763 (vCPU)", 8], ramGb: 32, diskGb: 256, owner: null, group: "Servers", tags: ["server", "virtual", "hyper-v"] },
  { n: 14, hostname: "OPS-LT-0007", profile: "offline", os: [...OS.w11_23h2], maker: ["Lenovo", "ThinkPad E14 Gen 5"], cpu: ["AMD Ryzen 5 7530U", 12], ramGb: 16, diskGb: 512, owner: null, group: "Operations", tags: ["laptop", "spare"] },
];

export const DEMO_EMPLOYEES = [
  ["Priya Raman", "Finance", "Financial Analyst"],
  ["Tom Gallagher", "Finance", "Accounts Payable Officer"],
  ["Mei Chen", "Engineering", "Senior Design Engineer"],
  ["Daniel Okafor", "Engineering", "Software Engineer"],
  ["Sofia Rossi", "Engineering", "Project Engineer"],
  ["Jack Nguyen", "Reception", "Front Desk Coordinator"],
  ["Hannah Walsh", "Reception", "Office Administrator"],
  ["Omar Haddad", "Human Resources", "HR Business Partner"],
  ["Grace Kim", "Human Resources", "Recruitment Coordinator"],
  ["Lucas Brown", "Marketing", "Content Producer"],
] as const;

export const GROUP_MARKER = "Created by demo seed";

/** Deterministic pseudo-random generator so the demo looks the same each time it is seeded. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

/** Synthetic utilisation for a profile at a point in time (business-hours curve plus noise). */
export function sample(profile: Profile, t: Date, r: () => number, diskBase: number) {
  const hour = t.getHours() + t.getMinutes() / 60;
  const workday = Math.max(0, Math.sin(((hour - 7) / 11) * Math.PI)); // peaks ~12:30
  let cpu = 6 + workday * 28 + r() * 10;
  let mem = 42 + workday * 18 + r() * 6;
  const disk = diskBase + r() * 0.3;
  const recentHours = (Date.now() - t.getTime()) / 3_600_000;
  if (profile === "busy") {
    cpu += 22;
    mem += 15;
  }
  if (profile === "highcpu" && recentHours < 2.5) cpu = 93 + r() * 6;
  if (profile === "highmem") mem = 86 + r() * 6 + (recentHours < 1 ? 3 : 0);
  return {
    cpu: Math.round(clamp(cpu) * 10) / 10,
    mem: Math.round(clamp(mem) * 10) / 10,
    disk: Math.round(clamp(disk) * 10) / 10,
    netIn: Math.round((20_000 + workday * 900_000 + r() * 300_000) * (profile === "busy" ? 3 : 1)),
    netOut: Math.round((8_000 + workday * 250_000 + r() * 90_000) * (profile === "busy" ? 2 : 1)),
  };
}

export function diskBaseFor(profile: Profile, n: number) {
  if (profile === "lowdisk") return 95.6;
  return 38 + ((n * 7) % 35);
}

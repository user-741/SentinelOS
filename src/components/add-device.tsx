"use client";

import { copyText } from "@/components/copy-button";
import { downloadText } from "@/lib/download";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, CheckCircle2, Copy, Download, Loader2, Plus } from "lucide-react";
import { Button, Label, Select } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/client-api";

type Created = { id: string; expiresAt: string; maxUses: number; command: string; cmdFile: string; shellCommand: string | null; addresses: string[] };
type Status = { useCount: number; maxUses: number; expired: boolean; device: { id: string; hostname: string } | null };

export function AddDeviceButton({ size }: { size?: "sm" | "default" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [many, setMany] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [os, setOs] = useState<"windows" | "unix">("windows");

  function reset() {
    setCreated(null);
    setStatus(null);
    setError(null);
    setCopied(false);
  }

  async function create() {
    setBusy(true);
    setError(null);
    const r = await apiRequest<Created>("/api/enrollment-tokens", "POST", { maxUses: Number(many), expiresInHours: Number(many) > 1 ? 72 : 24 });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setCreated(r.data);
  }

  // Wait for the computer to check in.
  useEffect(() => {
    if (!created || !open) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/enrollment-tokens/${created.id}`);
      if (r.ok) {
        const s: Status = await r.json();
        setStatus(s);
        if (s.useCount > 0) router.refresh();
      }
    }, 3000);
    return () => clearInterval(t);
  }, [created, open, router]);

  async function copy() {
    if (!created) return;
    if (await copyText(os === "unix" && created.shellCommand ? created.shellCommand : created.command)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } else setError("Could not copy automatically. Select the command and press Ctrl+C.");
  }

  function download() {
    if (!created) return;
    downloadText("Install-SentinelOS-Agent.cmd", created.cmdFile);
  }

  const connected = status && status.useCount > 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button size={size}>
          <Plus /> Add device
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl" title="Add a computer" description="Install the SentinelOS agent on the computer you want to monitor.">
        {!created ? (
          <div className="space-y-4">
            <ul className="space-y-1.5 text-sm text-muted-foreground">
              <li>• Windows 10, Windows 11 or Windows Server 2016 or later. Mac (macOS 12 or later) and Linux (with systemd) work too, with fewer features.</li>
              <li>• It must be on the same network as this computer, or able to reach it.</li>
              <li>• You need administrator rights on it (or sudo on Mac and Linux).</li>
              <li>• Keep SentinelOS open here while it connects.</li>
            </ul>
            <div className="space-y-1.5">
              <Label htmlFor="many">How many computers will use this code?</Label>
              <Select id="many" value={many} onChange={(e) => setMany(e.target.value)} className="w-full">
                <option value="1">Just one (expires in 24 hours)</option>
                <option value="10">Up to 10 (expires in 3 days)</option>
                <option value="50">Up to 50 (expires in 3 days)</option>
              </Select>
            </div>
            {error && <p className="text-sm text-crit">{error}</p>}
            <Button onClick={create} disabled={busy}>
              {busy && <Loader2 className="animate-spin" />} Create install command
            </Button>
          </div>
        ) : connected && created.maxUses === 1 ? (
          <div className="space-y-4 py-2 text-center">
            <CheckCircle2 className="mx-auto size-10 text-ok" />
            <div>
              <div className="text-base font-semibold">{status!.device?.hostname ?? "Computer"} is connected</div>
              <p className="mt-1 text-sm text-muted-foreground">Inventory and security details arrive over the next few minutes.</p>
            </div>
            {status!.device && (
              <Button asChild onClick={() => setOpen(false)}>
                <Link href={`/devices/${status!.device.id}`}>Open device</Link>
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div role="radiogroup" aria-label="Type of computer" className="inline-flex rounded-md border p-0.5 text-sm">
              {(["windows", "unix"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={os === k}
                  onClick={() => setOs(k)}
                  className={`rounded px-3 py-1 ${os === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  {k === "windows" ? "Windows" : "Mac or Linux"}
                </button>
              ))}
            </div>
            {os === "unix" ? (
              created.shellCommand ? (
                <ol className="space-y-3 text-sm">
                  <li>
                    <span className="font-medium">1. On the other computer,</span> open <strong>Terminal</strong> (on a Mac: Applications &gt; Utilities).
                  </li>
                  <li>
                    <span className="font-medium">2. Paste this command</span>, press Enter, and type that computer&apos;s password if asked:
                    <div className="relative mt-2">
                      <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-md border bg-background p-3 pr-24 font-mono text-[11px] leading-relaxed scrollbar-thin">{created.shellCommand}</pre>
                      <Button size="sm" variant="secondary" className="absolute right-2 top-2" onClick={copy}>
                        {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
                      </Button>
                    </div>
                  </li>
                  <li className="text-xs text-muted-foreground">On Mac and Linux you get health, alerts, software and process lists, and scripts. Security checks, remote desktop, isolation and app blocking are Windows only for now.</li>
                </ol>
              ) : (
                <p className="text-sm text-crit">Mac and Linux enrolment needs the console&apos;s certificate key. Restart SentinelOS and try again.</p>
              )
            ) : (
            <ol className="space-y-3 text-sm">
              <li>
                <span className="font-medium">1. On the other computer,</span> right-click Start and choose <strong>Terminal (Admin)</strong> or <strong>Windows PowerShell (Admin)</strong>.
              </li>
              <li>
                <span className="font-medium">2. Paste this command</span> and press Enter:
                <div className="relative mt-2">
                  <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-md border bg-background p-3 pr-24 font-mono text-[11px] leading-relaxed scrollbar-thin">{created.command}</pre>
                  <Button size="sm" variant="secondary" className="absolute right-2 top-2" onClick={copy}>
                    {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
                  </Button>
                </div>
              </li>
              <li>
                <span className="font-medium">No way to paste?</span> Download the installer file, copy it over on a USB stick, then right-click it and choose <strong>Run as administrator</strong>.
                <div className="mt-2">
                  <Button size="sm" variant="secondary" onClick={download}>
                    <Download /> Download installer file
                  </Button>
                </div>
              </li>
            </ol>
            )}
            <div className="flex items-center gap-2 rounded-md border bg-background px-3 py-2.5 text-sm">
              {connected ? <CheckCircle2 className="size-4 text-ok" /> : <Loader2 className="size-4 animate-spin text-muted-foreground" />}
              {status?.expired
                ? "This code has expired. Close this window and create a new one."
                : connected
                  ? `${status!.useCount} of ${status!.maxUses} computers connected. Latest: ${status!.device?.hostname ?? ""}`
                  : "Waiting for the computer to connect…"}
            </div>
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer select-none hover:text-foreground">It isn&apos;t connecting</summary>
              <ul className="mt-2 space-y-1.5 pl-4">
                <li>• If Windows asked whether to allow SentinelOS on your network, it must be allowed. Check Windows Security &gt; Firewall &gt; Allow an app.</li>
                <li>• Both computers must be on the same network. This computer is reachable at: {created.addresses.join(", ")}</li>
                <li>• If you see &quot;running scripts is disabled&quot;, your organisation blocks PowerShell scripts. Ask your administrator to allow the agent.</li>
                <li>• The agent writes a log to C:\ProgramData\SentinelOS\Agent\agent.log on Windows, /var/lib/sentinelos/agent.log on Linux, and /Library/Application Support/SentinelOS/agent.log on a Mac.</li>
              </ul>
            </details>
            <p className="text-xs text-muted-foreground">
              This code works {created.maxUses === 1 ? "once" : `for up to ${created.maxUses} computers`} and expires {new Date(created.expiresAt).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })}. Treat it like a password.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

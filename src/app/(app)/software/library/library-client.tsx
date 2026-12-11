"use client";

import { confirmDialog } from "@/components/confirm";
import { useRefresh } from "@/lib/use-refresh";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button, Input, Label, Select } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/client-api";

export function AddPackageForm({ suggestions }: { suggestions: { name: string; wingetId: string }[] }) {
  const { refresh } = useRefresh();
  const [kind, setKind] = useState<"WINGET" | "MSI">("WINGET");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(body: Record<string, unknown>, form?: HTMLFormElement) {
    setBusy(true);
    setMsg(null);
    const r = await apiRequest("/api/packages", "POST", body);
    if (!r.ok) {
      setBusy(false);
      return setMsg({ ok: false, text: r.error });
    }
    form?.reset();
    setMsg({ ok: true, text: `Added ${String(body.name)}.` });
    await refresh();
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      {suggestions.length > 0 && (
        <div>
          <div className="mb-2 text-xs font-medium text-muted-foreground">Common apps (one click)</div>
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((s) => (
              <Button key={s.wingetId} type="button" variant="secondary" size="sm" disabled={busy} onClick={() => add({ kind: "WINGET", name: s.name, wingetId: s.wingetId })}>
                <Plus /> {s.name}
              </Button>
            ))}
          </div>
        </div>
      )}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const base = { kind, name: f.get("name"), notes: f.get("notes") || undefined };
          void add(kind === "WINGET" ? { ...base, wingetId: f.get("wingetId") } : { ...base, msiUrl: f.get("msiUrl"), msiSha256: f.get("msiSha256"), msiProductCode: f.get("msiProductCode") || undefined }, e.currentTarget);
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="pkg-kind">Type</Label>
          <Select id="pkg-kind" value={kind} onChange={(e) => setKind(e.target.value as "WINGET" | "MSI")}>
            <option value="WINGET">winget package (Windows Package Manager)</option>
            <option value="MSI">MSI file from a link</option>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pkg-name">Name</Label>
          <Input id="pkg-name" name="name" required maxLength={120} placeholder="Google Chrome" />
        </div>
        {kind === "WINGET" ? (
          <div className="space-y-1.5">
            <Label htmlFor="pkg-winget">winget package ID</Label>
            <Input id="pkg-winget" name="wingetId" required className="font-mono" placeholder="Google.Chrome" />
            <p className="text-xs text-muted-foreground">Find it with: winget search &quot;app name&quot; (the Id column).</p>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="pkg-url">Download link (https)</Label>
              <Input id="pkg-url" name="msiUrl" required className="font-mono" placeholder="https://example.org/app.msi" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pkg-sha">SHA-256 of the file</Label>
              <Input id="pkg-sha" name="msiSha256" required className="font-mono" placeholder="64 letters and numbers" />
              <p className="text-xs text-muted-foreground">On Windows: Get-FileHash .\app.msi. PCs refuse to install a file that doesn&apos;t match.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pkg-code">Product code (optional, needed to remove it)</Label>
              <Input id="pkg-code" name="msiProductCode" className="font-mono" placeholder="{12345678-1234-1234-1234-123456789012}" />
            </div>
          </>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="pkg-notes">Notes (optional)</Label>
          <Input id="pkg-notes" name="notes" maxLength={500} />
        </div>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          Add to library
        </Button>
      </form>
      {msg && (
        <p role="status" className={msg.ok ? "text-sm text-ok" : "text-sm text-crit"}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

export function DeletePackageButton({ id, name }: { id: string; name: string }) {
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`Remove ${name} from the library`}
      title="Remove from the library"
      disabled={busy}
      onClick={async () => {
        if (!await confirmDialog(`Remove ${name} from the library? This doesn't uninstall it from any PC.`)) return;
        setBusy(true);
        const r = await apiRequest(`/api/packages/${id}`, "DELETE");
        if (r.ok) await refresh();
        else window.alert(r.error);
        setBusy(false);
      }}
    >
      <Trash2 />
    </Button>
  );
}

type Dev = { id: string; hostname: string; group: string | null };

export function DeployButton({ pkg, devices, groups, canRemove }: { pkg: { id: string; name: string; canUninstall: boolean }; devices: Dev[]; groups: { id: string; name: string; count: number }[]; canRemove: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<"INSTALL" | "UNINSTALL">("INSTALL");
  const [target, setTarget] = useState<"devices" | "group" | "all">("devices");
  const [groupId, setGroupId] = useState(groups[0]?.id ?? "");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = useMemo(() => devices.filter((d) => d.hostname.toLowerCase().includes(q.toLowerCase())).slice(0, 200), [devices, q]);
  const count = target === "all" ? devices.length : target === "group" ? (groups.find((g) => g.id === groupId)?.count ?? 0) : picked.size;

  async function deploy() {
    setError(null);
    if (count === 0) return setError("Choose at least one PC.");
    setBusy(true);
    const r = await apiRequest<{ deploymentId: string; queued: number }>("/api/deployments", "POST", {
      packageId: pkg.id,
      action,
      confirm: true,
      ...(target === "all" ? { all: true } : target === "group" ? { groupId } : { deviceIds: [...picked] }),
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setOpen(false);
    router.push(`/software/deployments/${r.data.deploymentId}`);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="secondary">
          Deploy
        </Button>
      </DialogTrigger>
      <DialogContent title={`Deploy ${pkg.name}`} description="Runs silently in the background on each PC. Results appear on the deployment page as PCs report back.">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="dep-action">Action</Label>
            <Select id="dep-action" value={action} onChange={(e) => setAction(e.target.value as "INSTALL" | "UNINSTALL")}>
              <option value="INSTALL">Install</option>
              {pkg.canUninstall && canRemove && <option value="UNINSTALL">Remove</option>}
            </Select>
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">PCs</legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="dep-target" checked={target === "devices"} onChange={() => setTarget("devices")} /> Choose PCs
            </label>
            {groups.length > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="dep-target" checked={target === "group"} onChange={() => setTarget("group")} /> A group
              </label>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="dep-target" checked={target === "all"} onChange={() => setTarget("all")} /> Every PC ({devices.length})
            </label>
          </fieldset>
          {target === "group" && (
            <Select aria-label="Group" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.count} PCs)
                </option>
              ))}
            </Select>
          )}
          {target === "devices" && (
            <div className="space-y-2">
              <Input aria-label="Search PCs" placeholder="Search PCs" value={q} onChange={(e) => setQ(e.target.value)} />
              <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-2">
                {shown.length === 0 && <div className="px-1 py-2 text-sm text-muted-foreground">No PCs match.</div>}
                {shown.map((d) => (
                  <label key={d.id} className="flex items-center gap-2 rounded px-1 py-1 text-sm hover:bg-accent/40">
                    <input
                      type="checkbox"
                      checked={picked.has(d.id)}
                      onChange={(e) => {
                        const next = new Set(picked);
                        if (e.target.checked) next.add(d.id);
                        else next.delete(d.id);
                        setPicked(next);
                      }}
                    />
                    {d.hostname}
                    {d.group && <span className="text-xs text-muted-foreground">{d.group}</span>}
                  </label>
                ))}
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-crit">
              {error}
            </p>
          )}
          <Button className="w-full" disabled={busy} variant={action === "UNINSTALL" ? "destructive" : "default"} onClick={deploy}>
            {busy && <Loader2 className="animate-spin" />}
            {action === "INSTALL" ? "Install" : "Remove"} on {count} PC{count === 1 ? "" : "s"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

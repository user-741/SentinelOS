import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { describeChange } from "@/lib/changes";
import { postureChecks, type PostureReport } from "@/lib/posture";
import { isPrivateUrl } from "@/lib/ai-url";
export { isPrivateUrl };

/**
 * Optional AI assistant through Ollama (free, runs on your own computer or server).
 * Nothing is sent anywhere else. It explains and drafts; a person always decides and sends.
 */
export const aiSchema = z
  .object({
    enabled: z.boolean(),
    url: z.string().trim().url("Enter the Ollama address, like http://127.0.0.1:11434").regex(/^https?:\/\//, "Use an http:// or https:// address").max(200),
    model: z.string().trim().min(1, "Choose a model").max(100).regex(/^[A-Za-z0-9._:/-]+$/, "Model names look like llama3.2 or qwen2.5:7b"),
  })
  .strict();
export type AiSettings = z.infer<typeof aiSchema>;

export async function getAi(): Promise<AiSettings | null> {
  const v = (await prisma.appSetting.findUnique({ where: { key: "ai" } }))?.value;
  const p = aiSchema.safeParse(v);
  return p.success ? p.data : null;
}

export class AiError extends Error {}

export async function listModels(url: string): Promise<string[]> {
  const res = await fetch(`${url.replace(/\/$/, "")}/api/tags`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!res) throw new AiError(`Couldn't reach Ollama at ${url}. Is it running? On the computer with Ollama, run "ollama serve".`);
  if (!res.ok) throw new AiError(`Ollama answered ${res.status}.`);
  const j = (await res.json().catch(() => ({}))) as { models?: { name: string }[] };
  return (j.models ?? []).map((m) => m.name);
}

const SYSTEM = [
  "You help IT technicians at a small business. Use only the facts given. If they don't show the cause, say so and say what to check next.",
  "Write plainly for someone who is busy: short sentences, no jargon without explaining it, no headings, no marketing words.",
  "Never invent device names, versions, settings or results. Never ask for or mention passwords.",
].join(" ");

async function chat(prompt: string, maxTokens = 500): Promise<{ text: string; model: string }> {
  const s = await getAi();
  if (!s?.enabled) throw new AiError("The AI assistant is off. Turn it on in Settings > AI assistant.");
  const res = await fetch(`${s.url.replace(/\/$/, "")}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: s.model, stream: false, options: { temperature: 0.2, num_predict: maxTokens }, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(180_000),
  }).catch((e) => {
    throw new AiError(e?.name === "TimeoutError" ? "The model took too long. Try a smaller model." : `Couldn't reach Ollama at ${s.url}.`);
  });
  const j = (await res.json().catch(() => ({}))) as { message?: { content?: string }; error?: string };
  if (!res.ok) throw new AiError(j.error?.includes("not found") ? `The model "${s.model}" isn't installed. On the Ollama computer run: ollama pull ${s.model}` : `Ollama said: ${j.error ?? res.status}`);
  const text = (j.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  if (!text) throw new AiError("The model didn't answer. Try again or choose another model.");
  return { text, model: s.model };
}

const line = (k: string, v: unknown) => (v === null || v === undefined || v === "" ? "" : `${k}: ${v}\n`);

async function deviceContext(id: string) {
  const d = await prisma.device.findUnique({
    where: { id },
    select: {
      hostname: true, osName: true, osVersion: true, osBuild: true, manufacturer: true, model: true, totalRamBytes: true, totalDiskBytes: true, freeDiskBytes: true, lastSeenAt: true, agentVersion: true, posture: true, agentHealth: true, isolatedAt: true,
      metrics: { orderBy: { collectedAt: "desc" }, take: 1, select: { cpuPercent: true, memoryPercent: true, diskPercent: true } },
      alerts: { where: { status: { not: "RESOLVED" } }, take: 10, orderBy: { detectedAt: "desc" }, select: { title: true, severity: true, detectedAt: true } },
      changes: { orderBy: { detectedAt: "desc" }, take: 15, select: { detectedAt: true, category: true, kind: true, subject: true, before: true, after: true } },
    },
  });
  if (!d) return null;
  const m = d.metrics[0];
  const checks = postureChecks(d.posture as PostureReport | null).filter((c) => c.ok === false).map((c) => c.label);
  let t = `PC ${d.hostname}\n`;
  t += line("Operating system", `${d.osName} ${d.osVersion}${d.osBuild ? ` build ${d.osBuild}` : ""}`);
  t += line("Hardware", [d.manufacturer, d.model].filter(Boolean).join(" "));
  t += line("Memory GB", d.totalRamBytes ? Math.round(Number(d.totalRamBytes) / 1024 ** 3) : null);
  t += line("Disk free GB", d.freeDiskBytes ? Math.round(Number(d.freeDiskBytes) / 1024 ** 3) : null);
  t += line("Latest use", m ? `CPU ${m.cpuPercent}%, memory ${m.memoryPercent}%, disk ${m.diskPercent}% full` : null);
  t += line("Last check-in", d.lastSeenAt?.toISOString());
  t += line("Security checks failing", checks.join(", ") || "none");
  t += line("Isolated from the network", d.isolatedAt ? "yes" : null);
  t += line("Agent health", d.agentHealth ? JSON.stringify(d.agentHealth).slice(0, 400) : null);
  t += `Open alerts:\n${d.alerts.map((a) => `- ${a.title} (${a.severity.toLowerCase()}, since ${a.detectedAt.toISOString()})`).join("\n") || "- none"}\n`;
  t += `Recent changes, newest first:\n${d.changes.map((c) => `- ${c.detectedAt.toISOString()} ${describeChange(c)}`).join("\n") || "- none recorded"}\n`;
  return { name: d.hostname, text: t };
}

export async function explainAlert(id: string) {
  const a = await prisma.alert.findUnique({ where: { id }, select: { title: true, description: true, recommendation: true, severity: true, detectedAt: true, occurrences: true, deviceId: true } });
  if (!a) throw new AiError("Alert not found");
  const dev = await deviceContext(a.deviceId);
  const prompt = `Explain this alert to a technician in 4 to 7 sentences: what it means for the person using the PC, the most likely cause based on the recent changes (say which change if one fits, or say none fits), and what to do first.\n\nAlert: ${a.title}\nDetails: ${a.description}\nSuggested fix: ${a.recommendation ?? "none"}\nSeverity: ${a.severity}\nFirst seen: ${a.detectedAt.toISOString()}, seen ${a.occurrences} times\n\n${dev?.text ?? ""}`;
  return chat(prompt);
}

export async function summariseDevice(id: string) {
  const dev = await deviceContext(id);
  if (!dev) throw new AiError("Device not found");
  return chat(`Summarise this PC's health for a technician in 3 to 6 sentences. Say what needs attention first and why. If everything looks fine, say so.\n\n${dev.text}`);
}

export async function draftTicketReply(id: string) {
  const t = await prisma.ticket.findUnique({
    where: { id },
    select: {
      number: true, title: true, description: true, status: true, deviceId: true,
      requester: { select: { name: true } },
      comments: { orderBy: { createdAt: "asc" }, take: 30, select: { body: true, isInternal: true, requesterId: true, author: { select: { name: true } } } },
    },
  });
  if (!t) throw new AiError("Ticket not found");
  const dev = t.deviceId ? await deviceContext(t.deviceId) : null;
  const history = t.comments.map((c) => `${c.requesterId ? "Requester" : c.isInternal ? `Internal note by ${c.author?.name ?? "technician"}` : `Reply by ${c.author?.name ?? "technician"}`}: ${c.body.slice(0, 800)}`).join("\n");
  const prompt = `Draft the technician's next reply to ${t.requester?.name ?? "the person who raised this ticket"} (first name only), in 2 to 6 short sentences. Be friendly and concrete: say what you'll do or ask them to do, step by step if needed. Don't promise times. Don't mention internal notes. Output only the reply text.\n\nTicket #${t.number}: ${t.title}\nStatus: ${t.status}\nThey wrote: ${t.description.slice(0, 2000)}\n\nConversation so far:\n${history || "none"}\n\n${dev?.text ?? ""}`;
  return chat(prompt, 400);
}

/** Validates user-supplied command parameters against a template's declared spec. Pure. */
export type ParamSpec =
  | { name: string; type: "string"; pattern: string; required: boolean; description: string }
  | { name: string; type: "int"; min: number; max: number; required: boolean; description: string }
  | { name: string; type: "enum"; values: string[]; required: boolean; description: string };

export function validateParams(spec: ParamSpec[], input: Record<string, unknown>): { ok: true; values: Record<string, string | number> } | { ok: false; error: string } {
  const values: Record<string, string | number> = {};
  const known = new Set(spec.map((p) => p.name));
  for (const k of Object.keys(input)) if (!known.has(k)) return { ok: false, error: `Unknown parameter "${k}"` };
  for (const p of spec) {
    const raw = input[p.name];
    if (raw === undefined || raw === null || raw === "") {
      if (p.required) return { ok: false, error: `${p.description || p.name} is required` };
      continue;
    }
    if (p.type === "int") {
      const n = typeof raw === "number" ? raw : Number(String(raw).trim());
      if (!Number.isInteger(n) || n < p.min || n > p.max) return { ok: false, error: `${p.description || p.name} must be a whole number from ${p.min} to ${p.max}` };
      values[p.name] = n;
    } else if (p.type === "enum") {
      const v = String(raw);
      if (!p.values.includes(v)) return { ok: false, error: `${p.description || p.name} must be one of: ${p.values.join(", ")}` };
      values[p.name] = v;
    } else {
      const v = String(raw).trim();
      if (v.length > 2048 || !new RegExp(p.pattern).test(v)) return { ok: false, error: `${p.description || p.name} contains characters that are not allowed` };
      values[p.name] = v;
    }
  }
  return { ok: true, values };
}

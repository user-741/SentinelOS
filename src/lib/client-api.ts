/** Small fetch wrapper for client components. Returns a readable error message on failure. */
export async function apiRequest<T = unknown>(url: string, method: "POST" | "PATCH" | "DELETE", body?: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = Array.isArray(data.issues) && data.issues.length ? `: ${data.issues.map((i: { message: string }) => i.message).join(", ")}` : "";
      return { ok: false, error: (data.error ?? `Request failed (${res.status})`) + detail };
    }
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
}

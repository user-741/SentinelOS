import { describe, expect, it } from "vitest";
import { isPrivateUrl } from "@/lib/ai-url";

describe("AI assistant address check", () => {
  it("treats this computer and private networks as private", () => {
    for (const u of ["http://127.0.0.1:11434", "http://localhost:11434", "http://[::1]:11434", "http://192.168.1.20:11434", "http://10.0.0.5", "http://172.20.1.1", "http://100.100.1.2", "http://ai-box:11434", "http://gpu.local:11434"]) expect(isPrivateUrl(u), u).toBe(true);
  });
  it("flags public addresses", () => {
    for (const u of ["https://api.example.com", "http://8.8.8.8:11434", "http://172.32.0.1", "http://100.128.0.1", "not a url"]) expect(isPrivateUrl(u), u).toBe(false);
  });
});

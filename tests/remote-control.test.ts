import { describe, expect, it } from "vitest";
import { formatRustdeskId, parseRemoteControl, redactRemoteControl } from "@/lib/remote-control";

const out = 'Remote control is ready. RustDesk ID: 123456789\r\nSENTINELOS_REMOTE_CONTROL {"id":"123456789","version":"1.5.0","password":"AbCdEfGhJkMnPqRsTuVw"}\r\n';

describe("remote control output", () => {
  it("reads the ID, password and version", () => {
    expect(parseRemoteControl(out)).toEqual({ id: "123456789", password: "AbCdEfGhJkMnPqRsTuVw", version: "1.5.0" });
  });
  it("refuses anything that doesn't look right", () => {
    expect(parseRemoteControl(null)).toBeNull();
    expect(parseRemoteControl('SENTINELOS_REMOTE_CONTROL {"id":"12ab","password":"AbCdEfGhJkMnPqRsTuVw"}')).toBeNull();
    expect(parseRemoteControl('SENTINELOS_REMOTE_CONTROL {"id":"123456789","password":"short"}')).toBeNull();
    expect(parseRemoteControl("SENTINELOS_REMOTE_CONTROL {not json")).toBeNull();
  });
  it("never keeps the password in the saved output", () => {
    const saved = redactRemoteControl(out);
    expect(saved).not.toContain("AbCdEfGhJkMnPqRsTuVw");
    expect(saved).toContain("RustDesk ID: 123456789");
  });
  it("groups the ID for reading out", () => {
    expect(formatRustdeskId("123456789")).toBe("123 456 789");
    expect(formatRustdeskId("1234567890")).toBe("123 456 789 0");
  });
});

import { describe, expect, it } from "vitest";
import { deviceUpdateSchema, userCreateSchema } from "@/lib/validation";
import { validatePasswordStrength } from "@/lib/auth/password";
import { deviceListParams } from "@/lib/queries/device-params";

describe("input validation", () => {
  it("rejects unknown device fields (no mass assignment)", () => {
    expect(deviceUpdateSchema.safeParse({ hostname: "x" }).success).toBe(false);
    expect(deviceUpdateSchema.safeParse({ isSimulated: true, tags: [] }).success).toBe(false);
  });
  it("normalises and restricts tags", () => {
    expect(deviceUpdateSchema.parse({ tags: [" VIP "] }).tags).toEqual(["vip"]);
    expect(deviceUpdateSchema.safeParse({ tags: ["a b"] }).success).toBe(false);
    expect(deviceUpdateSchema.safeParse({ tags: ["$(rm -rf)"] }).success).toBe(false);
  });
  it("rejects empty updates", () => expect(deviceUpdateSchema.safeParse({}).success).toBe(false));
  it("only allows known roles", () =>
    expect(userCreateSchema.safeParse({ name: "a", email: "a@b.co", role: "ROOT", password: "x".repeat(12) }).success).toBe(false));
  it("constrains list query parameters", () => {
    expect(deviceListParams.safeParse({ sort: "hostname; DROP TABLE" }).success).toBe(false);
    expect(deviceListParams.parse({}).status).toBe("ALL");
  });
});

describe("password policy", () => {
  it.each([
    ["short1!A", false],
    ["alllowercase123!", false],
    ["NoNumbersHere!!", false],
    ["NoSymbols12345", false],
    ["Good-Passw0rd-26", true],
  ])("%s -> %s", (pw, ok) => expect(validatePasswordStrength(pw) === null).toBe(ok));
});

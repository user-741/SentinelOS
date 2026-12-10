import { describe, expect, it } from "vitest";
import { explainCloudAccount, graphErrorText, methodNames } from "@/lib/m365-explain";

const now = new Date("2026-12-11T00:00:00Z");
const ok = { found: true, upn: "jane@corp.test", displayName: "Jane Doe", accountEnabled: true, onPremisesSyncEnabled: false, lastSignIn: "2026-12-10T09:00:00Z", licenses: ["SPE_E3"], mfaMethods: ["Microsoft Authenticator"], riskLevel: "none", riskState: "none", unavailable: [] };

describe("Microsoft 365 account explanations", () => {
  it("says so when nothing is wrong", () => {
    const e = explainCloudAccount(ok, now);
    expect(e.reasons).toEqual([]);
    expect(e.verdict).toContain("Nothing on Jane Doe's Microsoft 365 account");
  });
  it("puts blocked sign-in first and offers to unblock", () => {
    const e = explainCloudAccount({ ...ok, accountEnabled: false, licenses: [] }, now);
    expect(e.verdict).toBe("Jane Doe can't sign in normally: sign-in is blocked, so they can't use email, Teams or any Microsoft 365 app. 1 more problem below.");
    expect(e.reasons[0].fix).toBe("unblock");
    expect(e.reasons[1].text).toContain("no licence");
  });
  it("sends synced accounts back to Active Directory instead of offering a fix that would fail", () => {
    const e = explainCloudAccount({ ...ok, accountEnabled: false, onPremisesSyncEnabled: true }, now);
    expect(e.reasons[0].fix).toBeUndefined();
    expect(e.reasons[0].text).toContain("Directory");
  });
  it("flags risky accounts and old or missing sign-ins", () => {
    expect(explainCloudAccount({ ...ok, riskLevel: "high", riskState: "atRisk" }, now).reasons[0]).toMatchObject({ problem: true, fix: "revoke" });
    expect(explainCloudAccount({ ...ok, riskLevel: "high", riskState: "remediated" }, now).reasons).toEqual([]);
    expect(explainCloudAccount({ ...ok, lastSignIn: "2026-08-01T00:00:00Z" }, now).reasons[0]).toMatchObject({ problem: false, fix: "block" });
    expect(explainCloudAccount({ ...ok, lastSignIn: null }, now).reasons[0].text).toBe("They have never signed in.");
    expect(explainCloudAccount({ ...ok, lastSignIn: undefined, unavailable: ["sign-in activity"] }, now).reasons).toEqual([]);
    expect(explainCloudAccount({ ...ok, mfaMethods: [] }, now).reasons[0].problem).toBe(false);
  });
  it("explains a missing account", () => {
    expect(explainCloudAccount({ found: false, upn: "nobody@corp.test" }, now).verdict).toContain('no Microsoft 365 account for "nobody@corp.test"');
  });
  it("names sign-in methods and leaves out the password", () => {
    expect(methodNames([{ "@odata.type": "#microsoft.graph.passwordAuthenticationMethod" }, { "@odata.type": "#microsoft.graph.microsoftAuthenticatorAuthenticationMethod" }, { "@odata.type": "#microsoft.graph.fido2AuthenticationMethod" }])).toEqual(["Microsoft Authenticator", "Security key"]);
  });
  it("turns Graph errors into next steps", () => {
    expect(graphErrorText(403, "Authorization_RequestDenied", "Insufficient privileges")).toContain("grant admin consent");
    expect(graphErrorText(400, "Request_BadRequest", "Unable to update the specified properties for on-premises mastered Directory Sync objects")).toContain("synced from Active Directory");
    expect(graphErrorText(500, undefined, undefined)).toBe("Microsoft answered 500.");
  });
});

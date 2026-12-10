/** Explains a Microsoft 365 (Entra ID) account in plain words. Pure, so it can be tested. */

export type CloudAccount = {
  found: boolean;
  upn: string;
  id?: string;
  displayName?: string;
  accountEnabled?: boolean;
  /** Synced from on-premises Active Directory: changes must be made there. */
  onPremisesSyncEnabled?: boolean | null;
  lastSignIn?: string | null;
  lastPasswordChange?: string | null;
  passwordNeverExpires?: boolean;
  licenses?: string[];
  /** Names of registered sign-in methods other than password, e.g. "Microsoft Authenticator". */
  mfaMethods?: string[] | null;
  /** From Identity Protection, when the tenant has it: none | low | medium | high. */
  riskLevel?: string | null;
  riskState?: string | null;
  /** Things we couldn't read because a permission or licence is missing. */
  unavailable?: string[];
};

export type CloudAction = "unblock" | "block" | "revoke";
export type Reason = { problem: boolean; text: string; fix?: CloudAction };

const METHOD_NAMES: Record<string, string> = {
  "#microsoft.graph.microsoftAuthenticatorAuthenticationMethod": "Microsoft Authenticator",
  "#microsoft.graph.phoneAuthenticationMethod": "Phone (text or call)",
  "#microsoft.graph.fido2AuthenticationMethod": "Security key",
  "#microsoft.graph.windowsHelloForBusinessAuthenticationMethod": "Windows Hello for Business",
  "#microsoft.graph.softwareOathAuthenticationMethod": "Authenticator app (code)",
  "#microsoft.graph.emailAuthenticationMethod": "Email (password reset only)",
  "#microsoft.graph.temporaryAccessPassAuthenticationMethod": "Temporary access pass",
  "#microsoft.graph.platformCredentialAuthenticationMethod": "Platform credential",
};

/** Graph authentication methods to friendly names, leaving out the password itself. */
export function methodNames(methods: { "@odata.type"?: string }[]): string[] {
  return [...new Set(methods.map((m) => m["@odata.type"] ?? "").filter((t) => t && t !== "#microsoft.graph.passwordAuthenticationMethod").map((t) => METHOD_NAMES[t] ?? t.replace("#microsoft.graph.", "").replace(/AuthenticationMethod$/, "")))];
}

const days = (iso: string | null | undefined, now: Date) => (iso ? Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000) : null);

export function explainCloudAccount(a: CloudAccount, now = new Date()): { verdict: string; reasons: Reason[] } {
  if (!a.found) return { verdict: `There's no Microsoft 365 account for "${a.upn}". Check the spelling, or the address they actually sign in with.`, reasons: [] };
  const name = a.displayName || a.upn;
  const reasons: Reason[] = [];
  const synced = !!a.onPremisesSyncEnabled;
  if (a.accountEnabled === false) {
    reasons.push({
      problem: true,
      text: synced ? "Sign-in is blocked. This account comes from your Active Directory, so it was disabled there: enable it in Directory and it will sync within about 30 minutes." : "Sign-in is blocked, so they can't use email, Teams or any Microsoft 365 app.",
      fix: synced ? undefined : "unblock",
    });
  }
  if (a.riskLevel && ["high", "medium"].includes(a.riskLevel) && a.riskState === "atRisk") {
    reasons.push({ problem: true, text: `Microsoft flagged this account as ${a.riskLevel} risk, which can block sign-in. Make sure it's really them, then sign them out everywhere and have them change their password.`, fix: "revoke" });
  }
  if (a.licenses && a.licenses.length === 0) reasons.push({ problem: true, text: "There's no licence on the account, so there's no mailbox and the Office apps won't activate. Assign a licence in the Microsoft 365 admin centre." });
  if (a.mfaMethods && a.mfaMethods.length === 0) reasons.push({ problem: false, text: "No second sign-in method is set up (like Microsoft Authenticator). If your tenant requires one, they'll be asked to set it up when they sign in." });
  const since = days(a.lastSignIn, now);
  if (since !== null && since >= 90) reasons.push({ problem: false, text: `They haven't signed in for ${since} days. If they've left, block sign-in.`, fix: synced ? undefined : "block" });
  if (a.lastSignIn === null && !a.unavailable?.includes("sign-in activity")) reasons.push({ problem: false, text: "They have never signed in." });
  const problems = reasons.filter((r) => r.problem);
  const first = problems[0]?.text.split(". ")[0].replace(/\.$/, "");
  const verdict = problems.length
    ? `${name} can't sign in normally: ${first.charAt(0).toLowerCase()}${first.slice(1)}.${problems.length > 1 ? ` ${problems.length - 1} more problem${problems.length > 2 ? "s" : ""} below.` : ""}`
    : `Nothing on ${name}'s Microsoft 365 account would stop them signing in. If they still can't, check their password (they can reset it themselves if self-service reset is on) and whether their device is compliant.`;
  return { verdict, reasons };
}

/** Turns a Graph error into words an administrator can act on. */
export function graphErrorText(status: number, code: string | undefined, message: string | undefined): string {
  if (status === 401) return "Microsoft rejected the app's sign-in. Check the tenant ID, client ID and that the client secret hasn't expired.";
  if (status === 403 || code === "Authorization_RequestDenied") return "The app doesn't have permission for that. In Entra ID, add the permission listed in Settings and grant admin consent.";
  if (status === 404) return "Not found.";
  if (status === 429) return "Microsoft is limiting requests. Try again in a minute.";
  if (code === "Request_BadRequest" && /on-premises|synchroniz/i.test(message ?? "")) return "This account is synced from Active Directory, so change it there instead (Directory).";
  return message ? `Microsoft said: ${message}` : `Microsoft answered ${status}.`;
}

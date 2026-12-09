/** Validation and helpers for the software package library. Pure, so it can be unit-tested. */
import { z } from "zod";

export const WINGET_ID = /^[A-Za-z0-9][A-Za-z0-9.+_-]{1,99}$/;
export const SHA256 = /^[A-Fa-f0-9]{64}$/;
export const PRODUCT_CODE = /^\{[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\}$/;
export const HTTPS_URL = /^https:\/\/[^\s"'<>]{4,2000}$/;

export const packageSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("WINGET"),
    name: z.string().trim().min(1).max(120),
    wingetId: z.string().trim().regex(WINGET_ID, "That doesn't look like a winget package ID, for example Google.Chrome"),
    notes: z.string().trim().max(500).optional(),
  }),
  z.object({
    kind: z.literal("MSI"),
    name: z.string().trim().min(1).max(120),
    msiUrl: z.string().trim().regex(HTTPS_URL, "Use an https:// link to the .msi file"),
    msiSha256: z.string().trim().regex(SHA256, "The SHA-256 is 64 letters and numbers. On Windows: Get-FileHash file.msi"),
    msiProductCode: z
      .string()
      .trim()
      .regex(PRODUCT_CODE, "The product code looks like {12345678-1234-1234-1234-123456789012}")
      .optional()
      .or(z.literal("").transform(() => undefined)),
    notes: z.string().trim().max(500).optional(),
  }),
]);

export type PackageLike = { kind: string; wingetId: string | null; msiUrl: string | null; msiSha256: string | null; msiProductCode: string | null };

/** Which approved command (and parameters) installs or removes a package. */
export function commandFor(p: PackageLike, action: "INSTALL" | "UNINSTALL"): { templateKey: string; parameters: Record<string, string> } | { error: string } {
  if (p.kind === "WINGET" && p.wingetId)
    return action === "INSTALL" ? { templateKey: "install-winget-package", parameters: { PackageId: p.wingetId } } : { templateKey: "uninstall-winget-package", parameters: { PackageId: p.wingetId } };
  if (p.kind === "MSI") {
    if (action === "INSTALL") return p.msiUrl && p.msiSha256 ? { templateKey: "install-msi", parameters: { Url: p.msiUrl, Sha256: p.msiSha256 } } : { error: "This package is missing its download link or SHA-256" };
    return p.msiProductCode ? { templateKey: "uninstall-msi", parameters: { ProductCode: p.msiProductCode } } : { error: "Add the MSI product code to this package to be able to remove it" };
  }
  return { error: "Unknown package type" };
}

/** Common apps with their winget IDs, offered as one-click additions to the library. */
export const SUGGESTED_PACKAGES = [
  { name: "Google Chrome", wingetId: "Google.Chrome" },
  { name: "Mozilla Firefox", wingetId: "Mozilla.Firefox" },
  { name: "Microsoft Teams", wingetId: "Microsoft.Teams" },
  { name: "Zoom", wingetId: "Zoom.Zoom" },
  { name: "Adobe Acrobat Reader", wingetId: "Adobe.Acrobat.Reader.64-bit" },
  { name: "7-Zip", wingetId: "7zip.7zip" },
  { name: "Notepad++", wingetId: "Notepad++.Notepad++" },
  { name: "VLC media player", wingetId: "VideoLAN.VLC" },
  { name: "Visual Studio Code", wingetId: "Microsoft.VisualStudioCode" },
  { name: "Slack", wingetId: "SlackTechnologies.Slack" },
] as const;

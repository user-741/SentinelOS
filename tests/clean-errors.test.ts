import { describe, expect, it } from "vitest";
import { cleanPowerShellErrors } from "@/lib/clean-errors";

describe("PowerShell error clean-up", () => {
  it("keeps only the message", () => {
    const raw = `C:\\ProgramData\\SentinelOS\\Agent\\jobs\\cmxijyrlt009h8wexfhx4jpac.ps1 : Microsoft Windows 11 Home can't accept Remote 
Desktop connections. Use Quick Assist (built into Windows) instead.
    + CategoryInfo          : NotSpecified: (:) [Write-Error], WriteErrorException
    + FullyQualifiedErrorId : Microsoft.PowerShell.Commands.WriteErrorException,cmxijyrlt009h8wexfhx4jpac.ps1
 `;
    expect(cleanPowerShellErrors(raw)).toBe("Microsoft Windows 11 Home can't accept Remote Desktop connections. Use Quick Assist (built into Windows) instead.");
  });
  it("leaves ordinary text alone", () => {
    expect(cleanPowerShellErrors("Disk is full")).toBe("Disk is full");
  });
});

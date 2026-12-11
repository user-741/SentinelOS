import { describe, expect, it } from "vitest";
import { actionLabel, detailsText } from "@/lib/audit-format";

describe("audit log wording", () => {
  it("names known actions in plain words", () => {
    expect(actionLabel("command.queue")).toBe("Sent a command");
    expect(actionLabel("device.enroll")).toBe("Computer added");
  });
  it("makes a readable label for unknown actions", () => {
    expect(actionLabel("ai.ticket")).toBe("Asked the AI assistant to draft a reply");
    expect(actionLabel("widget.refresh")).toBe("Refresh widget");
    expect(actionLabel("something_new")).toBe("Something new");
  });
  it("turns details into one line without JSON", () => {
    const t = detailsText({ status: "SUCCEEDED", exitCode: 0, template: "release-isolation" });
    expect(t).toBe("release isolation · succeeded · exit code 0");
    expect(detailsText({ risk: "DISRUPTIVE", hostname: "CAMERON", template: "block-websites", parameters: { Sites: "youtube.com" } })).toBe("block websites · Sites youtube.com");
    expect(detailsText(null)).toBe("");
    expect(t).not.toMatch(/[{}"]/);
  });
});

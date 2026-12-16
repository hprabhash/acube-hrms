// The message shown after a reload that a finished security change asked for.
import { describe, expect, it } from "vitest";
import { doneNotice } from "./done-notice";

describe("doneNotice", () => {
  it("names each finished change", () => {
    expect(doneNotice("password")).toBe("Password changed. Your other sessions were signed out.");
    expect(doneNotice("two-step-on")).toBe("Two-step verification is on.");
    expect(doneNotice("two-step-off")).toBe("Two-step verification is off.");
    expect(doneNotice("google-off")).toBe("Google account unlinked. Your other sessions were signed out.");
  });
  it("ignores anything else", () => {
    expect(doneNotice(undefined)).toBeUndefined();
    expect(doneNotice("<script>")).toBeUndefined();
  });
});

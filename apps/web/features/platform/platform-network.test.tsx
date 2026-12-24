// D-52 part 2 (IMP-394): in a company's sheet, the platform team turns the company's IP allow-list
// off with a reason, the recovery for a company whose org admins are all outside it.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { disableIpAllowlist } from "./platform-client";
import { NetworkRecovery } from "./platform-network";

const ID = "0193a7aa-0000-7000-8000-0000000000a1";

describe("disableIpAllowlist", () => {
  it("posts the reason and reads each answer", async () => {
    const seen: Call[] = [];
    const answers = [204, 409, 404, 422, 401, 500];
    let n = 0;
    const { api } = routedApi((c) => {
      seen.push(c);
      return [answers[n++]!];
    });
    const kinds = [];
    for (let i = 0; i < answers.length; i++) kinds.push((await disableIpAllowlist(api, ID, "Admins locked out")).kind);
    expect(kinds).toEqual(["ok", "not_enabled", "not_found", "invalid", "signed_out", "error"]);
    expect(seen[0]!.url).toBe(`/platform/tenants/${ID}/ip-allowlist/disable`);
    expect(seen[0]!.method).toBe("POST");
    expect(seen[0]!.body).toEqual({ reason: "Admins locked out" });
  });
});

describe("NetworkRecovery", () => {
  it("asks for a reason, then turns the list off", async () => {
    const calls: string[] = [];
    const { container } = render(<NetworkRecovery companyName="Tamil Bytes" run={async (r) => (calls.push(r), { kind: "ok" })} />);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Turn off IP allow-list" }));
    const confirm = screen.getByRole("button", { name: "Turn off for Tamil Bytes" });
    expect(confirm).toHaveProperty("disabled", true);
    await userEvent.type(screen.getByLabelText("Reason"), "  Admins moved office  ");
    await userEvent.click(confirm);
    expect(calls).toEqual(["Admins moved office"]);
    expect(await screen.findByText(/IP allow-list is off/)).toBeTruthy();
    expect(screen.queryByLabelText("Reason")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when the list was already off, and lets the form be closed", async () => {
    render(<NetworkRecovery companyName="Tamil Bytes" run={async () => ({ kind: "not_enabled" })} />);
    await userEvent.click(screen.getByRole("button", { name: "Turn off IP allow-list" }));
    await userEvent.type(screen.getByLabelText("Reason"), "Admins locked out");
    await userEvent.click(screen.getByRole("button", { name: "Turn off for Tamil Bytes" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/already off/);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Reason")).toBeNull();
  });
});

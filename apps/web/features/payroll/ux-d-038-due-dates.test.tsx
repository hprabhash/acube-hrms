// UX-D-038 (Statutory.dc.html L2256 "Compliance calendar"; owner decision D-80 (10)): the statutory
// due dates are the rule family filing_due, provisional with its source, edited as a version by
// payroll in Statutory rules › Due dates; professional tax days per state start empty. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { StatutoryRules } from "./statutory-rules";
import { ruleRows, validateRule } from "./statutory-rules-spec";

const rule = { pfDays: 15, esiDays: 15, tdsDepositDay: 7, tdsMarchDepositDay: 30, statementDue: ["07-31", "10-31", "01-31", "05-31"], lwfDays: { KA: 15, TN: 31 } };
const list = () => ({
  data: [
    {
      family: "filing_due",
      locked: false,
      versions: [
        {
          effectiveFrom: "2020-01-01",
          rule,
          source: { ref: "Provisional default (Z-28e; D-10, D-15)", tag: "C", alternative: "Form 138's Q2 to Q4 dates are from a secondary source" },
          origin: "default",
          ruleSha: "a".repeat(64),
          confirmation: null,
        },
      ],
    },
  ],
  formats: [],
  closedThrough: "2026-11-30",
  canEdit: true,
  canConfirm: false,
});

describe("the statutory due dates (UX-D-038)", () => {
  it("reads each due date in words, PT days per state empty", () => {
    const rows = Object.fromEntries(ruleRows("filing_due", rule));
    expect(rows["PF: days after the wage month"]).toBe("15");
    expect(rows["TDS statement (Form 138) due"]).toBe("April to June: 31 Jul; July to September: 31 Oct; October to December: 31 Jan; January to March: 31 May");
    expect(rows["Labour welfare fund: days after the month deducted"]).toBe("Karnataka: 15 days; Tamil Nadu: 31 days");
    expect(rows["Professional tax: days after the statement's period"]).toBe("None set: Karnataka keeps its s.6A rule; other states have no due date");
  });

  it("checks the statement dates and each state's days", () => {
    expect(validateRule("filing_due", rule)).toEqual({});
    expect(validateRule("filing_due", { ...rule, statementDue: ["07-31", "02-30", "01-31", "5-31"] })).toEqual({
      "statementDue.1": "Enter a real day as MM-DD, like 07-31.",
      "statementDue.3": "Enter a real day as MM-DD, like 07-31.",
    });
    expect(validateRule("filing_due", { ...rule, ptDays: { mh: 30, KA: 61 } })).toEqual({
      "ptDays.0.code": "Enter the state's code in capitals, like MH.",
      "ptDays.1.days": "Enter a whole number from 0 to 60.",
    });
  });

  it("adds a version that sets Maharashtra's professional tax due date", async () => {
    let post: Call | undefined;
    const { api } = routedApi((c) => {
      if (c.method === "POST" && decodeURIComponent(c.url) === "/payroll/statutory-rules/filing_due/versions") {
        post = c;
        return [201, { family: "filing_due", locked: false, versions: [] }];
      }
      return c.url === "/payroll/statutory-rules" ? [200, list()] : [500];
    });
    const user = userEvent.setup();
    const { container } = render(<StatutoryRules api={api} today="2026-12-20" />);
    await user.click(await screen.findByRole("tab", { name: "Due dates" }));
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("Statutory due dates")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(panel).getByRole("button", { name: "Add a version" }));
    const dialog = await screen.findByRole("dialog", { name: "New version: Statutory due dates" });
    const pt = within(dialog).getByRole("group", { name: "Professional tax: days after the statement's period" });
    await user.click(within(pt).getByRole("button", { name: "Add a state" }));
    await user.type(within(pt).getByLabelText("State code 1"), "MH");
    await user.type(within(pt).getByLabelText("Days 1"), "30");
    await user.clear(within(dialog).getByLabelText("From"));
    await user.type(within(dialog).getByLabelText("From"), "2027-01-01");
    await user.type(within(dialog).getByLabelText("Source"), "Maharashtra PT Act (example)");
    await user.type(within(dialog).getByLabelText("Why it changes"), "Our PT state");
    await user.click(within(dialog).getByRole("button", { name: "Save version" }));
    await waitFor(() => expect(post).toBeDefined());
    expect((post!.body as { rule: unknown }).rule).toEqual({ ...rule, ptDays: { MH: 30 } });
  });
});

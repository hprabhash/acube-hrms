// UX-D-038 (Statutory.dc.html L2256: the header's "Compliance calendar", lucide calendar; owner
// decision D-80 (10)): the tax year's statutory due dates as an .ics file, made in the browser from
// the filing tracker's list, each event saying the date is provisional with its source; a PT state
// without due dates is named in the tracker. Fictional data.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

const saved = vi.hoisted(() => ({ files: [] as { name: string; blob: Blob }[] }));
vi.mock("@/lib/save-file", () => ({ saveFile: (name: string, blob: Blob) => saved.files.push({ name, blob }) }));

import { ComplianceCalendarButton, FilingTracker } from "./filing-tracker";
import { complianceIcs, type FilingList } from "./filing-tracker-client";

const filing = (kind: string, period: string, name: string, periodLabel: string, authority: string, dueDate: string, deducted: string | null, record: unknown = null) => ({
  kind, period, name, periodLabel, authority, dueDate, deducted, record,
});
const list = (ptDueUnset?: string) => ({
  taxYear: "2026-27",
  provisional: true,
  source: "Income-tax Rules 2026 r.218, r.219; EPF Scheme para 38",
  ...(ptDueUnset ? { ptDueUnset } : {}),
  filings: [
    filing("pf", "2026-10", "PF (ECR and payment)", "October 2026", "EPFO", "2026-11-15", "4368.00", {
      filedOn: "2026-11-11", reference: "TRRN0001", bsrCode: null, paid: "4368.00", note: null, recordedBy: "Pavithra Payroll", recordedAt: "2026-11-11T10:00:00Z",
    }),
    filing("tds_deposit", "2026-11", "TDS deposit (salary)", "November 2026", "Income Tax", "2026-12-07", "21046.00"),
    filing("tds_statement", "2026-27-Q3", "TDS statement, Form 138", "Q3 (October to December)", "Income Tax", "2027-01-31", null),
  ],
});

describe("the compliance calendar (UX-D-038)", () => {
  it("makes an all-day event a filing, provisional with its source, filed ones marked", () => {
    const ics = complianceIcs(list() as FilingList, "2026-12-20T05:00:00.000Z");
    const lines = ics.split("\r\n");
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(lines).toContain("X-WR-CALNAME:Statutory filings 2026-27");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(lines).toContain("UID:tds_deposit-2026-11@filings.acube-hrms");
    expect(lines).toContain("DTSTART;VALUE=DATE:20261207");
    expect(lines).toContain("DTEND;VALUE=DATE:20261208");
    expect(lines).toContain("SUMMARY:Due: TDS deposit (salary)\\, November 2026");
    expect(lines).toContain("SUMMARY:Filed: PF (ECR and payment)\\, October 2026");
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain(
      "DESCRIPTION:Income Tax. Amount ₹21\\,046. Provisional due date (Income-tax Rules 2026 r.218\\, r.219\\; EPF Scheme para 38): verify with your payroll adviser.",
    );
    expect(unfolded).toContain("DESCRIPTION:Income Tax. Provisional due date");
    expect(lines.every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("downloads the tax year's calendar from the header", async () => {
    saved.files.length = 0;
    const { api, calls } = routedApi((c) => (c.url === "/payroll/filings" ? [200, list()] : [500]));
    const user = userEvent.setup();
    const { container } = render(<ComplianceCalendarButton api={api} today="2026-12-20" />);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Compliance calendar" }));
    await waitFor(() => expect(saved.files).toHaveLength(1));
    expect(calls[0]!.url).toBe("/payroll/filings");
    expect(saved.files[0]!.name).toBe("Compliance_calendar_2026-27.ics");
    expect(saved.files[0]!.blob.type).toBe("text/calendar;charset=utf-8");
  });

  it("says why a refused download did nothing", async () => {
    saved.files.length = 0;
    const { api } = routedApi(() => [403, { status: 403, code: "forbidden" }]);
    const user = userEvent.setup();
    render(<ComplianceCalendarButton api={api} today="2026-12-20" />);
    await user.click(screen.getByRole("button", { name: "Compliance calendar" }));
    expect(await screen.findByText("Couldn't make the compliance calendar")).toBeTruthy();
    expect(saved.files).toHaveLength(0);
  });

  it("names the professional tax state without due dates in the tracker", async () => {
    const { api } = routedApi((c) => (c.url === "/payroll/filings" ? [200, list("Maharashtra")] : [500]));
    render(<FilingTracker api={api} today="2026-12-20" canRecord />);
    expect(
      await screen.findByText(
        "Professional tax due dates for Maharashtra are not set, so its statements are not listed. Set them in Payroll › Statutory rules › Due dates.",
      ),
    ).toBeTruthy();
  });
});

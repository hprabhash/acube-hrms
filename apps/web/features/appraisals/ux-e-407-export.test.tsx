// UX-E-407 (Appraisals.dc.html script L2737 "Export ratings", download icon, primary; owner
// decision D-78 (7)): HR's cycle shows Export ratings only to a holder of appraisals.export, held by
// no role by default; it makes the cycle's ratings into a private CSV file, opened when ready, and
// says when the permission is missing. Fictional data.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { HrAppraisalCycle } from "./hr-appraisals";

const cycle = {
  id: "c1", year: 2026, periodStart: "2026-01-01", periodEnd: "2026-12-31", selfReviewEnabled: true, selfReviewDue: "2027-01-15",
  managerReviewDue: "2027-01-31", ratingLabels: ["Not met", "Partly met", "Met", "Exceeded", "Far exceeded"], status: "open",
  openedAt: "2026-12-17T09:00:00Z", closedAt: null, version: '"1"', minServiceDays: 0,
};
const detail = {
  cycle,
  counts: { total: 0, selfReview: 0, managerReview: 0, hrReview: 0, signedOff: 0 },
  appraisals: [],
  reminded: { selfReview: null, rating: null, autoSelfReview: null, autoRating: null },
};

function fake(exportReply: () => [number, unknown]) {
  return routedApi((c) =>
    c.url === "/hr/appraisal-cycles/c1"
      ? [200, detail, { etag: '"1"' }]
      : c.url === "/hr/appraisal-cycles/c1/exports"
        ? exportReply()
        : c.url === "/files/f1/download-link"
          ? [200, { url: "https://files.example/f1", expiresAt: "2026-12-27T06:05:00Z" }]
          : c.url === "/policy-settings"
            ? [200, { data: [] }]
            : [500],
  );
}

describe("Export ratings (UX-E-407)", () => {
  it("is not drawn without the export permission", async () => {
    const { api } = fake(() => [500, {}]);
    render(<HrAppraisalCycle api={api} cycleId="c1" manage />);
    await screen.findByRole("heading", { name: "Appraisal 2026" });
    expect(screen.queryByRole("button", { name: "Export ratings" })).toBeNull();
  });

  it("makes the cycle's ratings into a private file and opens it", async () => {
    const openUrl = vi.fn();
    const { api, calls } = fake(() => [200, { exportId: "x1", fileId: "f1", fileName: "appraisal-ratings-2026.csv", rows: 18, expiresAt: "2026-12-28T09:00:00Z" }]);
    render(<HrAppraisalCycle api={api} cycleId="c1" manage canExport openUrl={openUrl} />);
    const button = await screen.findByRole("button", { name: "Export ratings" });
    expect(button.className).toContain("bg-ac-primary");
    await userEvent.click(button);
    expect((await screen.findByRole("status", { name: "Exported 18 rows" })).textContent).toContain("Only you can download it");
    expect(openUrl).toHaveBeenCalledWith("https://files.example/f1");
    expect(calls.find((c) => c.url === "/hr/appraisal-cycles/c1/exports")?.method).toBe("POST");
  });

  it("says when the permission is missing", async () => {
    const { api } = fake(() => [403, { type: "about:blank", title: "Forbidden", status: 403, code: "forbidden" }]);
    render(<HrAppraisalCycle api={api} cycleId="c1" manage canExport openUrl={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Export ratings" }));
    await waitFor(() => expect(screen.getByRole("alert", { name: "Couldn't export" }).textContent).toContain("You need the ratings export permission. Ask an administrator."));
  });
});

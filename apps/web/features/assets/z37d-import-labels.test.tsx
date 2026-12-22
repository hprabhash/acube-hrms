// Z-37d (owner decisions D-27 (9), (10) and D-37; KL-95): the asset import, checked row by row
// before anything is saved, and printable labels with the tag and a QR code, against the fake API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AssetImport, AssetLabels, IMPORT_TEMPLATE } from "./import-labels";

const hq = { id: "b1", name: "Head office" };
const laptop = {
  id: "a1",
  tag: "LAP-0101",
  category: "laptop",
  name: "Lenovo ThinkPad T14",
  serialNumber: null,
  purchaseDate: null,
  purchaseValue: null,
  vendor: null,
  warrantyEnd: null,
  refreshOn: null,
  status: "in_stock",
  notes: null,
  holder: null,
  branch: hq,
  updatedAt: "2026-12-01T08:00:00Z",
};
const csv = (text: string) => new File([text], "devices.csv", { type: "text/csv" });

describe("The asset import (D-27 (9))", () => {
  it("offers the template, checks a file row by row and saves it only when clean", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url !== "/asset-imports") return [500];
      const body = c.body as { csv: string; save: boolean };
      if (body.csv.includes("LAP 1"))
        return [200, { rows: 2, created: 0, problems: [{ line: 2, column: "tag", message: "Use capitals, digits and hyphens, like LAP-0042." }, { line: 3, column: null, message: "This row has 2 values; the header has 3." }] }];
      return [200, { rows: 2, created: body.save ? 2 : 0, problems: [] }];
    });
    const { container } = render(<AssetImport api={api} />);
    const template = screen.getByRole("link", { name: "Download the template" });
    expect(template.getAttribute("download")).toBe("asset-import-template.csv");
    expect(IMPORT_TEMPLATE.split("\n")[0]).toBe(
      "tag,category,name,serial_number,purchase_date,purchase_value,vendor,warranty_end,refresh_on,branch_code,status,notes",
    );

    await userEvent.click(screen.getByRole("button", { name: "Check file" }));
    expect(screen.getByText("Choose a CSV file.")).toBeTruthy();
    await userEvent.upload(screen.getByLabelText(/^CSV file/), csv("tag,category,name\nLAP 1,laptop,X\nLAP-2,laptop\n"));
    await userEvent.click(screen.getByRole("button", { name: "Check file" }));
    const table = await screen.findByRole("table", { name: "Problems in the file" });
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(table.textContent).toContain("Use capitals, digits and hyphens");
    expect(table.textContent).toContain("Whole row");
    expect(screen.getByText("Nothing was saved. Fix these 2 problems and check the file again.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Import/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.upload(screen.getByLabelText(/^CSV file/), csv("tag,category,name\nLAP-1,laptop,X\nLAP-2,laptop,Y\n"));
    await userEvent.click(screen.getByRole("button", { name: "Check file" }));
    expect(await screen.findByText("All 2 rows are ready to import.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Import 2 devices" }));
    expect((await screen.findByRole("status")).textContent).toContain("Imported 2 devices.");
    const posts = calls.filter((c) => c.url === "/asset-imports").map((c) => (c.body as { save: boolean }).save);
    expect(posts).toEqual([false, false, true]);
  });
});

describe("Printable labels (D-27 (10))", () => {
  it("draws a label with the tag and a QR code linking to the device, and prints", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    const { api, calls } = routedApi((c) =>
      c.url === "/assets"
        ? [200, { data: [laptop, { ...laptop, id: "a2", tag: "MON-0201", name: "Dell P2422H", branch: null }], page: { limit: 100, nextCursor: null } }]
        : c.url === "/branches"
          ? [200, { data: [{ ...hq, code: "HQ" }] }]
          : [500],
    );
    const { container } = render(<AssetLabels api={api} origin="https://hrms.example.in" />);
    const sheet = await screen.findByRole("list", { name: "Labels" });
    const labels = within(sheet).getAllByRole("listitem");
    expect(labels).toHaveLength(2);
    expect(labels[0]?.textContent).toContain("LAP-0101");
    expect(labels[0]?.textContent).toContain("Lenovo ThinkPad T14");
    expect(within(labels[0]!).getByRole("img", { name: "QR code for LAP-0101" })).toBeTruthy();
    expect(container.querySelector(".print-sheet")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.type(screen.getByLabelText(/^Search/), "LAP");
    await userEvent.click(screen.getByRole("button", { name: "Show" }));
    await screen.findByRole("list", { name: "Labels" });
    expect(calls.some((c) => c.url === "/assets" && c.search.includes("q=LAP") && c.search.includes("limit=100"))).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Print 2 labels" }));
    expect(print).toHaveBeenCalled();
    print.mockRestore();
  });
});

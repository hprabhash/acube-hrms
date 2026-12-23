// Z-43e (IMP-356; D-37): payroll imports the tax year's pay and tax paid outside ACUBE from a CSV
// file. The template names the columns; the dry run lists the problems and saves nothing; a clean
// file is recorded in one step. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { YTD_IMPORT_TEMPLATE, YearToDateImport } from "./ytd-import";

const file = (text: string) => new File([text], "ytd.csv", { type: "text/csv" });

describe("the year-to-date import (Z-43e)", () => {
  it("offers a template with the columns the import reads", () => {
    const [header, ...rows] = YTD_IMPORT_TEMPLATE.trim().split("\n");
    expect(header!.split(",")).toEqual([
      "employee_code", "tax_year", "paid_through", "months_paid", "gross", "taxable", "tds",
      "employee_pf", "professional_tax", "hra", "basic", "half_year_gross",
    ]);
    for (const r of rows) expect(r.split(",")[2]).toMatch(/^\d{4}-\d{2}$/);
  });

  it("lists the dry run's problems, then records a clean file", async () => {
    const user = userEvent.setup();
    let n = 0;
    const { api, calls } = routedApi((c) => {
      if (c.url !== "/ytd-imports") return [404, { status: 404, title: "Not found" }];
      n++;
      if (n === 1) return [200, { rows: 1, created: 0, problems: [{ line: 2, column: "paid_through", message: "The month is within the tax year, April to March." }] }];
      if (n === 2) return [200, { rows: 1, created: 0, problems: [] }];
      return [200, { rows: 1, created: 1, problems: [] }];
    });
    const { container } = render(<YearToDateImport api={api} />);
    const section = screen.getByRole("region", { name: "Import year-to-date figures" });
    expect(within(section).getByRole("link", { name: /Download the template/ }).getAttribute("download")).toBe("year-to-date-template.csv");
    const input = within(section).getByLabelText("CSV file");
    await user.upload(input, file("employee_code\n"));
    await user.click(within(section).getByRole("button", { name: "Check file" }));
    const table = await within(section).findByRole("table", { name: "Problems in the file" });
    expect(within(table).getByText("The month is within the tax year, April to March.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.upload(input, file("employee_code\nfixed\n"));
    await user.click(within(section).getByRole("button", { name: "Check file" }));
    await user.click(await within(section).findByRole("button", { name: "Import 1 person" }));
    expect((await within(section).findByRole("status")).textContent).toBe("Imported 1 person.");
    expect(calls.map((c) => (c.body as { save: boolean }).save)).toEqual([false, false, true]);
  });
});

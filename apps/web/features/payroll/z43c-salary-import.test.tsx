// Z-43c (IMP-354; D-37): payroll imports salary revisions from a CSV file. The template names the
// columns; the dry run lists the problems and saves nothing; a clean file is recorded in one step.
// Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { SALARY_IMPORT_TEMPLATE, SalaryImport } from "./salary-import";

const file = (text: string) => new File([text], "salaries.csv", { type: "text/csv" });

describe("the salary import (Z-43c)", () => {
  it("offers a template with the columns the import reads", () => {
    const [header, ...rows] = SALARY_IMPORT_TEMPLATE.trim().split("\n");
    expect(header!.split(",")).toEqual(["employee_code", "effective_from", "annual_ctc", "structure", "reason"]);
    for (const r of rows) expect(r.split(",")[1]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("lists the dry run's problems, then records a clean file", async () => {
    const user = userEvent.setup();
    let n = 0;
    const { api, calls } = routedApi((c) => {
      if (c.url !== "/salary-imports") return [404, { status: 404, title: "Not found" }];
      n++;
      if (n === 1) return [200, { rows: 1, created: 0, problems: [{ line: 2, column: "structure", message: "No salary structure has this name." }] }];
      if (n === 2) return [200, { rows: 1, created: 0, problems: [] }];
      return [200, { rows: 1, created: 1, problems: [] }];
    });
    const { container } = render(<SalaryImport api={api} />);
    const section = screen.getByRole("region", { name: "Import salaries" });
    expect(within(section).getByRole("link", { name: /Download the template/ }).getAttribute("download")).toBe("salary-import-template.csv");
    const input = within(section).getByLabelText("CSV file");
    await user.upload(input, file("employee_code\n"));
    await user.click(within(section).getByRole("button", { name: "Check file" }));
    const table = await within(section).findByRole("table", { name: "Problems in the file" });
    expect(within(table).getByText("No salary structure has this name.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.upload(input, file("employee_code\nfixed\n"));
    await user.click(within(section).getByRole("button", { name: "Check file" }));
    await user.click(await within(section).findByRole("button", { name: "Import 1 salary" }));
    expect((await within(section).findByRole("status")).textContent).toBe("Imported 1 salary.");
    expect(calls.map((c) => (c.body as { save: boolean }).save)).toEqual([false, false, true]);
  });
});

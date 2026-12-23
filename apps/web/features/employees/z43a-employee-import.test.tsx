// Z-43a (IMP-351; D-37, D-32 (2)): HR imports employees from a CSV file. The template names the
// columns; the dry run lists every problem by line and column and saves nothing; a clean file is
// imported in one step. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { EMPLOYEE_IMPORT_TEMPLATE, EmployeeImport } from "./employee-import";

const file = (text: string) => new File([text], "people.csv", { type: "text/csv" });

describe("the employee import (Z-43a)", () => {
  it("offers a template with every column the import reads, and no password", () => {
    const header = EMPLOYEE_IMPORT_TEMPLATE.split("\n")[0]!;
    expect(header.split(",")).toEqual([
      "employee_code", "first_name", "middle_name", "last_name", "preferred_name", "work_email", "mobile_phone", "birth_date", "gender",
      "joining_date", "status", "employment_type", "contract_ends", "branch_code", "department", "designation", "reporting_manager_code",
    ]);
    expect(EMPLOYEE_IMPORT_TEMPLATE).not.toMatch(/password/i);
  });

  it("lists the dry run's problems, then imports a clean file", async () => {
    const user = userEvent.setup();
    let call = 0;
    const { api, calls } = routedApi((c) => {
      if (c.url !== "/employee-imports") return [404, { status: 404, title: "Not found" }];
      call++;
      if (call === 1) return [200, { rows: 2, created: 0, problems: [{ line: 3, column: "branch_code", message: "No branch of the company has this code." }] }];
      if (call === 2) return [200, { rows: 2, created: 0, problems: [] }];
      return [200, { rows: 2, created: 2, problems: [] }];
    });
    const { container } = render(<EmployeeImport api={api} />);
    const section = screen.getByRole("region", { name: "Import employees" });
    expect(within(section).getByRole("link", { name: /Download the template/ }).getAttribute("download")).toBe("employee-import-template.csv");
    const input = within(section).getByLabelText("CSV file");
    await user.upload(input, file("first_name\n"));
    await user.click(within(section).getByRole("button", { name: "Check file" }));
    const table = await within(section).findByRole("table", { name: "Problems in the file" });
    expect(within(table).getByText("No branch of the company has this code.")).toBeTruthy();
    expect(within(section).getByText(/Nothing was saved/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.upload(input, file("first_name\nfixed\n"));
    await user.click(within(section).getByRole("button", { name: "Check file" }));
    await user.click(await within(section).findByRole("button", { name: "Import 2 people" }));
    expect((await within(section).findByRole("status")).textContent).toBe("Imported 2 people.");
    expect(calls.map((c) => (c.body as { save: boolean }).save)).toEqual([false, false, true]);
  });
});

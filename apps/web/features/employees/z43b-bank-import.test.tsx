// Z-43b (IMP-353; D-37, D-28 (1)): bank managers import employees' bank accounts from a CSV file.
// The template names the columns; the dry run lists the problems and saves nothing; a clean file is
// imported in one step. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { BANK_IMPORT_TEMPLATE, BankAccountImport } from "./employee-import";

const file = (text: string) => new File([text], "banks.csv", { type: "text/csv" });

describe("the bank account import (Z-43b)", () => {
  it("offers a template with the columns the import reads, its numbers 9 to 18 digits", () => {
    const [header, ...rows] = BANK_IMPORT_TEMPLATE.trim().split("\n");
    expect(header!.split(",")).toEqual(["employee_code", "account_holder_name", "account_number", "ifsc", "is_primary"]);
    for (const r of rows) expect(r.split(",")[2]).toMatch(/^[0-9]{9,18}$/);
  });

  it("lists the dry run's problems, then imports a clean file", async () => {
    const user = userEvent.setup();
    let n = 0;
    const { api, calls } = routedApi((c) => {
      if (c.url !== "/bank-account-imports") return [404, { status: 404, title: "Not found" }];
      n++;
      if (n === 1) return [200, { rows: 1, created: 0, problems: [{ line: 2, column: "account_number", message: "Enter 9 to 18 digits." }] }];
      if (n === 2) return [200, { rows: 1, created: 0, problems: [] }];
      return [200, { rows: 1, created: 1, problems: [] }];
    });
    const { container } = render(<BankAccountImport api={api} />);
    const section = screen.getByRole("region", { name: "Import bank accounts" });
    expect(within(section).getByRole("link", { name: /Download the template/ }).getAttribute("download")).toBe("bank-account-import-template.csv");
    const input = within(section).getByLabelText("CSV file");
    await user.upload(input, file("employee_code\n"));
    await user.click(within(section).getByRole("button", { name: "Check file" }));
    const table = await within(section).findByRole("table", { name: "Problems in the file" });
    expect(within(table).getByText("Enter 9 to 18 digits.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.upload(input, file("employee_code\nfixed\n"));
    await user.click(within(section).getByRole("button", { name: "Check file" }));
    await user.click(await within(section).findByRole("button", { name: "Import 1 account" }));
    expect((await within(section).findByRole("status")).textContent).toBe("Imported 1 account.");
    expect(calls.map((c) => (c.body as { save: boolean }).save)).toEqual([false, false, true]);
  });
});

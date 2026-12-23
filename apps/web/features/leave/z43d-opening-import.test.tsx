// Z-43d (IMP-355; D-37): HR imports opening leave balances from a CSV file. The template names the
// columns; the dry run lists the problems and saves nothing; a clean file is credited in one step.
// Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { OPENING_IMPORT_TEMPLATE, OpeningLeaveImport } from "./opening-import";

const file = (text: string) => new File([text], "balances.csv", { type: "text/csv" });

describe("the opening leave balance import (Z-43d)", () => {
  it("offers a template with the columns the import reads", () => {
    const [header, ...rows] = OPENING_IMPORT_TEMPLATE.trim().split("\n");
    expect(header!.split(",")).toEqual(["employee_code", "leave_type", "year", "days", "reason"]);
    for (const r of rows) expect(r.split(",")[2]).toMatch(/^\d{4}$/);
  });

  it("lists the dry run's problems, then credits a clean file", async () => {
    const user = userEvent.setup();
    let n = 0;
    const { api, calls } = routedApi((c) => {
      if (c.url !== "/leave-opening-imports") return [404, { status: 404, title: "Not found" }];
      n++;
      if (n === 1) return [200, { rows: 1, created: 0, problems: [{ line: 2, column: "leave_type", message: "No leave type has this code." }] }];
      if (n === 2) return [200, { rows: 1, created: 0, problems: [] }];
      return [200, { rows: 1, created: 1, problems: [] }];
    });
    const { container } = render(<OpeningLeaveImport api={api} />);
    const section = screen.getByRole("region", { name: "Import opening balances" });
    expect(within(section).getByRole("link", { name: /Download the template/ }).getAttribute("download")).toBe("leave-opening-balances-template.csv");
    const input = within(section).getByLabelText("CSV file");
    await user.upload(input, file("employee_code\n"));
    await user.click(within(section).getByRole("button", { name: "Check file" }));
    const table = await within(section).findByRole("table", { name: "Problems in the file" });
    expect(within(table).getByText("No leave type has this code.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.upload(input, file("employee_code\nfixed\n"));
    await user.click(within(section).getByRole("button", { name: "Check file" }));
    await user.click(await within(section).findByRole("button", { name: "Import 1 balance" }));
    expect((await within(section).findByRole("status")).textContent).toBe("Imported 1 balance.");
    expect(calls.map((c) => (c.body as { save: boolean }).save)).toEqual([false, false, true]);
  });
});

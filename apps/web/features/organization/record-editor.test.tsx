// The shared add/edit dialog (organization records, the attendance rules). Z-52a/b (KL-121): with
// `dated`, it offers "Apply the change: Now / From a later day" and hands the chosen day to save.
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { RecordEditor } from "./record-editor";

const field = [{ name: "graceMinutes", label: "Grace minutes", required: true }];

describe("RecordEditor dated ahead", () => {
  it("hands the chosen day to save, and none for now", async () => {
    const save = vi.fn(async () => ({ kind: "ok" as const, data: {} }));
    const user = userEvent.setup();
    const { baseElement, rerender } = render(
      <RecordEditor open onOpenChange={() => {}} title="Change the grace minutes" submitLabel="Save" fields={field} initial={{ graceMinutes: "15" }}
        editing conflictField="graceMinutes" save={save} onSaved={() => {}} dated={{ today: "2026-12-23", closedThrough: "2026-12-31" }} />,
    );
    await user.click(screen.getByRole("radio", { name: "From a later day" }));
    const from = screen.getByLabelText("From") as HTMLInputElement;
    expect(from.value).toBe("2027-01-01");
    expect(await axeViolations(baseElement)).toEqual([]);
    fireEvent.change(from, { target: { value: "2026-12-30" } });
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Choose a day after 31 Dec 2026, when the closed period ends.")).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(from, { target: { value: "2027-02-01" } });
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenLastCalledWith({ graceMinutes: "15" }, "2027-02-01");
    rerender(
      <RecordEditor open onOpenChange={() => {}} title="Change the grace minutes" submitLabel="Save" fields={field} initial={{ graceMinutes: "15" }}
        editing conflictField="graceMinutes" save={save} onSaved={() => {}} />,
    );
    expect(screen.queryByRole("radio", { name: "From a later day" })).toBeNull();
  });

  it("says a dated change's own refusals", async () => {
    const save = vi.fn(async () => ({ kind: "conflict" as const, code: "scheduled_change_exists" }));
    const user = userEvent.setup();
    render(
      <RecordEditor open onOpenChange={() => {}} title="Change the grace minutes" submitLabel="Save" fields={field} initial={{ graceMinutes: "15" }}
        editing conflictField="graceMinutes" save={save} onSaved={() => {}} dated={{ today: "2026-12-23", closedThrough: null }} />,
    );
    await user.click(screen.getByRole("radio", { name: "From a later day" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("A change is already dated for that day");
  });
});

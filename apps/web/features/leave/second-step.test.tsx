// Z-31c (D-21; KL-92 rest): a request waiting for HR's second step says so to the employee.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CorrectionStatusPill } from "@/features/attendance/my-attendance";
import { RequestStatus } from "./my-leave";

describe("the second step's status", () => {
  it("shows With HR for a pending request at HR's step, and Pending otherwise", () => {
    const { unmount } = render(<RequestStatus status="pending" secondStep />);
    expect(screen.getByText("With HR")).toBeTruthy();
    unmount();
    render(<RequestStatus status="pending" />);
    expect(screen.getByText("Pending")).toBeTruthy();
  });

  it("does the same for an attendance correction", () => {
    render(<CorrectionStatusPill status="pending" secondStep />);
    expect(screen.getByText("With HR")).toBeTruthy();
  });
});

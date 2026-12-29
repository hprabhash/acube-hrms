// The export button (D-08): secondary by default, primary when the screen's main action is the
// export (UX-E-418, Reports.dc.html: Excel as the primary).
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { primaryClass } from "@/components/app/kit";
import { routedApi } from "@/lib/fake-api";
import { ExportFileButton } from "./export-button";

describe("ExportFileButton", () => {
  const { api } = routedApi(() => [500]);
  const start = async () => ({ kind: "error" as const });

  it("is a secondary button by default", () => {
    render(<ExportFileButton api={api} start={start} openUrl={() => undefined} forbidden="No access" />);
    expect(screen.getByRole("button", { name: "Export CSV" }).className).not.toBe(primaryClass);
  });

  it("is the primary button when asked", () => {
    render(<ExportFileButton api={api} start={start} openUrl={() => undefined} forbidden="No access" label="Export Excel" primary />);
    expect(screen.getByRole("button", { name: "Export Excel" }).className).toBe(primaryClass);
  });
});

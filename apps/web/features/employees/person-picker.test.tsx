// The shared person picker (KL-81): server-side search, the chosen person kept, filters.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import type { ApiClient } from "@acube/api-client";
import { PersonPicker } from "./person-picker";

const person = (id: string, name: string, code: string, status = "active") => ({
  id,
  employeeCode: code,
  displayName: name,
  workEmail: null,
  status,
  position: null,
});
const first = [person("e1", "Asha A", "ATS-000001"), person("e2", "Bala B", "ATS-000002", "exited")];
const far = person("e9", "Zara Z", "ATS-000150");

function server() {
  return routedApi((c) => {
    if (c.url !== "/employees") return [404, { status: 404 }];
    const q = new URLSearchParams(c.search).get("q");
    return [200, { data: q ? [far] : first, page: { limit: 20, nextCursor: null } }];
  });
}

function Harness({ api, accept, keep }: { api: ApiClient; accept?: (p: { status: string }) => boolean; keep?: { value: string; label: string }[] }) {
  const [v, setV] = useState("");
  return (
    <>
      <PersonPicker api={api} label="Buddy" findLabel="Find a buddy" value={v} onChange={setV} accept={accept} keep={keep} />
      <output aria-label="chosen">{v}</output>
    </>
  );
}

const optionNames = () => [...(screen.getByLabelText("Buddy") as HTMLSelectElement).options].map((o) => o.textContent);

describe("PersonPicker", () => {
  it("finds someone beyond the first page by name, and keeps them once chosen", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<Harness api={api} />);
    await waitFor(() => expect(optionNames()).toContain("Asha A · ATS-000001"));
    await user.type(screen.getByLabelText("Find a buddy"), "Zara");
    await waitFor(() => expect(optionNames()).toContain("Zara Z · ATS-000150"));
    expect(calls.some((c) => c.url === "/employees" && new URLSearchParams(c.search).get("q") === "Zara")).toBe(true);
    await user.selectOptions(screen.getByLabelText("Buddy"), "e9");
    expect(screen.getByLabelText("chosen").textContent).toBe("e9");
    await user.clear(screen.getByLabelText("Find a buddy"));
    await waitFor(() => expect(optionNames()).toContain("Asha A · ATS-000001"));
    expect(optionNames()).toContain("Zara Z · ATS-000150");
  });

  it("does not search on one letter", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<Harness api={api} />);
    await user.type(screen.getByLabelText("Find a buddy"), "Z");
    await new Promise((r) => setTimeout(r, 400));
    expect(calls.some((c) => new URLSearchParams(c.search).has("q"))).toBe(false);
  });

  it("lists only the people it accepts, and keeps today's value", async () => {
    const { api } = server();
    render(<Harness api={api} accept={(p) => p.status !== "exited"} keep={[{ value: "e7", label: "Today's buddy" }]} />);
    await waitFor(() => expect(optionNames()).toContain("Asha A · ATS-000001"));
    expect(optionNames()).not.toContain("Bala B · ATS-000002");
    expect(optionNames()).toContain("Today's buddy");
  });
});

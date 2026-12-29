// Z-41c1 (IMP-341; KL-117): skills and certifications. The person adds and changes their own; the
// reporting manager endorses a skill; HR verifies a certification; what each may do comes from the
// server. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { SkillsPanel } from "./skills";

const kube = { id: "s1", name: "Kubernetes", category: "cloud_devops", proficiency: 3, years: 4, endorsedBy: "Mohan M", endorsedAt: "2026-12-20T10:00:00Z", version: 2 };
const go = { id: "s2", name: "Go", category: "languages_frameworks", proficiency: 2, years: null, endorsedBy: null, endorsedAt: null, version: 1 };
const cka = {
  id: "c1",
  name: "Certified Kubernetes Application Developer",
  issuer: "The Linux Foundation",
  issuedOn: "2025-01-15",
  expiresOn: "2027-01-15",
  credentialId: "LF-12345",
  documentId: null,
  status: "expiring",
  verifiedBy: null,
  verifiedAt: null,
  version: 1,
};
const view = (over: object = {}) => ({ employeeId: "e1", skills: [kube, go], certifications: [cka], canEdit: true, canEndorse: false, canVerify: false, ...over });

function skillsApi(base: object, over: (c: Call) => [number, unknown?] | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.method === "GET" && (c.url === "/me/skills" || c.url === "/employees/e1/skills")) return [200, view(base)];
    if (c.method === "GET" && (c.url === "/me/documents" || c.url === "/employees/e1/documents")) return [200, { data: [] }];
    return [404];
  });
}

describe("Skills and certifications (Z-41c1)", () => {
  it("shows one's own skills and certifications, and adds a skill", async () => {
    const { api, calls } = skillsApi({}, (c) =>
      c.method === "POST" && c.url === "/me/skills/skills" ? [201, view({ skills: [kube, go, { ...go, id: "s3", name: "Terraform", category: "cloud_devops", proficiency: 1 }] })] : undefined,
    );
    const { container } = render(<SkillsPanel api={api} scope={{ kind: "me" }} />);
    expect(await screen.findByText("Kubernetes · Advanced")).toBeTruthy();
    expect(screen.getByText("Cloud and DevOps · 4 years · Endorsed by Mohan M")).toBeTruthy();
    expect(screen.getByText("Renew soon")).toBeTruthy();
    expect(screen.getByText(/Not verified yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Endorse/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Verify/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Add skill" }));
    const dialog = screen.getByRole("dialog", { name: "Add a skill" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Add skill" }));
    expect(within(dialog).getByText("Enter the skill.")).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText("Skill"), "Terraform");
    await userEvent.selectOptions(within(dialog).getByLabelText("Category"), "cloud_devops");
    await userEvent.selectOptions(within(dialog).getByLabelText("Proficiency"), "1");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add skill" }));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ name: "Terraform", category: "cloud_devops", proficiency: 1, years: null });
    expect((await screen.findByRole("status", { name: "Skill added" })).textContent).toContain("Terraform added.");
  });

  it("says a skill is already listed", async () => {
    const { api } = skillsApi({}, (c) => (c.method === "POST" ? [409, { code: "skill_exists" }] : undefined));
    render(<SkillsPanel api={api} scope={{ kind: "me" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Add skill" }));
    const dialog = screen.getByRole("dialog", { name: "Add a skill" });
    await userEvent.type(within(dialog).getByLabelText("Skill"), "go");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add skill" }));
    expect(await within(dialog).findByText("This skill is already listed.")).toBeTruthy();
  });

  it("lets the reporting manager endorse a skill, and nothing else", async () => {
    const { api, calls } = skillsApi({ canEdit: false, canEndorse: true }, (c) =>
      c.method === "PUT" && c.url === "/employees/e1/skills/skills/s2/endorsement" ? [200, view({ canEdit: false, canEndorse: true, skills: [kube, { ...go, endorsedBy: "Mohan M" }] })] : undefined,
    );
    render(<SkillsPanel api={api} scope={{ kind: "employee", employeeId: "e1", name: "Asha A" }} />);
    expect(await screen.findByRole("button", { name: "Withdraw endorsement of Kubernetes" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add skill" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Change/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Endorse Go" }));
    expect(calls.some((c) => c.method === "PUT" && c.url === "/employees/e1/skills/skills/s2/endorsement")).toBe(true);
    expect((await screen.findByRole("status", { name: "Skill endorsed" })).textContent).toContain("Go endorsed.");
  });

  it("lets HR verify a certification, and checks the dates of a new one", async () => {
    const { api, calls } = skillsApi({ canVerify: true }, (c) =>
      c.method === "POST" && c.url === "/employees/e1/skills/certifications/c1/verify" ? [200, view({ canVerify: true, certifications: [{ ...cka, verifiedBy: "Hema HR" }] })] : undefined,
    );
    render(<SkillsPanel api={api} scope={{ kind: "employee", employeeId: "e1", name: "Asha A" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Verify Certified Kubernetes Application Developer" }));
    expect(calls.some((c) => c.url === "/employees/e1/skills/certifications/c1/verify")).toBe(true);
    expect(await screen.findByText(/Verified by Hema HR/)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Add certification" }));
    const dialog = screen.getByRole("dialog", { name: "Add a certification" });
    await userEvent.type(within(dialog).getByLabelText("Certification"), "AWS Solutions Architect");
    await userEvent.type(within(dialog).getByLabelText("Issued by"), "Amazon Web Services");
    await userEvent.type(within(dialog).getByLabelText("Issue date"), "2026-03-01");
    await userEvent.type(within(dialog).getByLabelText("Expiry date (optional)"), "2026-01-01");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add certification" }));
    expect(within(dialog).getByText("The expiry date is on or after the issue date.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST" && c.url === "/employees/e1/skills/certifications")).toBe(false);
  });

  it("explains a stale change", async () => {
    const { api } = skillsApi({}, (c) => (c.method === "DELETE" ? [412, { code: "stale" }] : undefined));
    render(<SkillsPanel api={api} scope={{ kind: "me" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove Go" }));
    expect((await screen.findByRole("alert", { name: "Couldn't make the change" })).textContent).toContain("This changed meanwhile. The latest is shown; try again.");
  });
});

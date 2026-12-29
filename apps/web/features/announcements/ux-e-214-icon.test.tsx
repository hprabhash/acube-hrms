// UX-E-214 (Announcements.dc.html L1043, POSTS L1957-1961; D-79): each post shows the icon HR chose
// on its neutral tile, in HR's cards, the reader's feed and the dashboard; the form's "Icon" choice
// sends it, the megaphone first and chosen by default. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { HrAnnouncements } from "./hr-announcements";
import { PostIcon } from "./announcement-parts";
import type { Post } from "./announcements-client";

const post: Post = {
  id: "p1", title: "2027 holiday calendar is out", body: "Each branch has its own list.", audience: { kind: "all", id: null, name: null },
  pinned: true, emailRequested: false, icon: "palm", status: "published", publishAt: null, publishedAt: "2026-12-15T04:30:00Z",
  archivedAt: null, reads: 1, audienceSize: 2, updatedAt: "2026-12-15T04:30:00Z", version: '"1"',
};

describe("the post icon", () => {
  it("draws the chosen icon, the megaphone for a general notice", () => {
    const { container } = render(
      <>
        <PostIcon icon="palm" />
        <PostIcon icon="receipt" size="sm" />
        <PostIcon icon="megaphone" />
      </>,
    );
    const svgs = Array.from(container.querySelectorAll("svg")).map((s) => s.getAttribute("class"));
    expect(svgs[0]).toContain("lucide-tree-palm");
    expect(svgs[1]).toContain("lucide-receipt");
    expect(svgs[2]).toContain("lucide-megaphone");
  });

  it("is chosen in the form and sent with the post", async () => {
    const user = userEvent.setup();
    const { api, calls } = routedApi((c) => {
      if (c.url === "/hr/announcements" && c.method === "GET") return [200, { kpis: { publishedLast30Days: 1, scheduled: 0, drafts: 0, readRate: null }, data: [post] }];
      if (c.url === "/hr/announcements" && c.method === "POST") return [201, { ...post, id: "p9", icon: "star" }];
      if (c.url === "/branches" || c.url === "/departments") return [200, { data: [] }];
      return [404];
    });
    render(<HrAnnouncements api={api} timeZone="Asia/Kolkata" now={new Date("2026-12-15T06:00:00Z")} />);
    const card = await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    expect(card.querySelector("svg.lucide-tree-palm")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "New announcement" }));
    const form = screen.getByRole("dialog", { name: "New announcement" });
    const icons = within(form).getByRole("radiogroup", { name: "Icon" });
    expect(within(icons).getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual([
      "General notice", "Date or deadline", "Holiday", "Pay or tax", "Appraisal", "Alert", "Training", "Celebration",
    ]);
    expect(within(icons).getByRole("radio", { name: "General notice" }).getAttribute("aria-checked")).toBe("true");
    await user.click(within(icons).getByRole("radio", { name: "Appraisal" }));
    expect(within(icons).getByRole("radio", { name: "Appraisal" }).getAttribute("aria-checked")).toBe("true");
    await user.type(within(form).getByLabelText(/^Title/), "Self-reviews open");
    await user.type(within(form).getByLabelText(/^Message/), "Submit by 15 December.");
    expect(await axeViolations(form)).toEqual([]);
    await user.click(within(form).getByRole("button", { name: "Publish" }));
    const sent = calls.find((c) => c.method === "POST" && c.url === "/hr/announcements");
    expect((sent?.body as { icon?: string }).icon).toBe("star");
  });
});

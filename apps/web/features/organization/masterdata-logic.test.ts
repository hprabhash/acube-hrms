// Master data (IMP-145, ORG-006): grouping and searching the lists, value checks before the API,
// and the words for use counts.
import { describe, expect, it } from "vitest";
import { groupLists, listSummary, usedByText, validateLabel, type ListInfo } from "./masterdata-logic";

const lists: ListInfo[] = [
  { key: "employee_statuses", group: "People & HR", name: "Employee statuses", description: "", editable: false, values: 4, hidden: 0, fixedNote: "Set by the system." },
  { key: "family_relations", group: "People & HR", name: "Family relations", description: "", editable: true, values: 6, hidden: 1, fixedNote: null },
  { key: "banks", group: "Payroll & banking", name: "Banks", description: "", editable: true, values: 0, hidden: 0, fixedNote: null },
  { key: "helpdesk_categories", group: "Help desk", name: "Help desk categories", description: "", editable: false, values: 4, hidden: 0, fixedNote: "Set by the system." },
];

describe("groupLists", () => {
  it("keeps the API's order, groups by group and adds the routing entry to Help desk", () => {
    const g = groupLists(lists, "");
    expect(g.map((x) => x.group)).toEqual(["People & HR", "Payroll & banking", "Help desk"]);
    expect(g[0]!.items.map((i) => i.key)).toEqual(["employee_statuses", "family_relations"]);
    expect(g[2]!.items.map((i) => i.key)).toEqual(["helpdesk_categories", "routing"]);
  });

  it("filters by name ignoring case and drops empty groups", () => {
    const g = groupLists(lists, "  BANK ");
    expect(g).toHaveLength(1);
    expect(g[0]!.items.map((i) => i.key)).toEqual(["banks"]);
    expect(groupLists(lists, "routing")[0]!.items.map((i) => i.key)).toEqual(["routing"]);
    expect(groupLists(lists, "zzz")).toEqual([]);
  });
});

describe("listSummary", () => {
  it("counts values and hidden ones, and names fixed lists", () => {
    expect(listSummary(lists[1]!)).toBe("6 values · 1 hidden");
    expect(listSummary(lists[2]!)).toBe("No values yet");
    expect(listSummary(lists[0]!)).toBe("4 values · set by the system");
    expect(listSummary({ ...lists[1]!, values: 1, hidden: 0 })).toBe("1 value");
  });
});

describe("validateLabel", () => {
  const existing = ["Canara Bank", "Indian Bank"];
  it("asks for a value of at most 80 characters", () => {
    expect(validateLabel("   ", existing)).toBe("Enter a value.");
    expect(validateLabel("x".repeat(81), existing)).toBe("Use at most 80 characters.");
  });
  it("refuses a value already in the list, ignoring case and spaces, hidden ones included", () => {
    expect(validateLabel("  canara BANK ", existing)).toBe("Canara Bank is already in the list.");
  });
  it("lets a rename keep its own label in another case", () => {
    expect(validateLabel("CANARA BANK", existing, "Canara Bank")).toBeNull();
    expect(validateLabel("Axis Bank", existing)).toBeNull();
  });
});

describe("usedByText", () => {
  it("says when nothing references the list yet, never guessing a count", () => {
    expect(usedByText(null)).toBe("Not used yet");
    expect(usedByText(0)).toBe("Not used");
    expect(usedByText(1)).toBe("1 record");
    expect(usedByText(1234)).toBe("1,234 records");
  });
});

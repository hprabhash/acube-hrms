// Z-28a2 (owner decision D-28 (3)): the EPF, ESI, PT, LWF and Shops Act number formats are a statutory
// rule family the payroll adviser confirms and locks, like the rates.
import { describe, expect, it } from "vitest";
import { familyTitle, ruleRows, validateRule } from "./statutory-rules-spec";

const rule = {
  epf: "^[A-Z]{5}[0-9]{10}$",
  esi: "^[0-9]{17}$",
  pt: "^[A-Z0-9][A-Z0-9/-]{2,29}$",
  lwf: "^[A-Z0-9][A-Z0-9/-]{2,29}$",
  shops: "^[A-Z0-9][A-Z0-9/-]{2,29}$",
};

describe("identifier formats (Z-28a2)", () => {
  it("names the family and lists each pattern", () => {
    expect(familyTitle("id_formats")).toBe("Registration number formats");
    expect(ruleRows("id_formats", rule)).toEqual([
      ["EPF establishment code", "^[A-Z]{5}[0-9]{10}$"],
      ["ESI employer code", "^[0-9]{17}$"],
      ["Professional tax registration", "^[A-Z0-9][A-Z0-9/-]{2,29}$"],
      ["Labour welfare fund registration", "^[A-Z0-9][A-Z0-9/-]{2,29}$"],
      ["Shops and establishments registration", "^[A-Z0-9][A-Z0-9/-]{2,29}$"],
    ]);
  });

  it("takes whole-value patterns only", () => {
    expect(validateRule("id_formats", rule)).toEqual({});
    const message = "Enter a pattern that starts with ^ and ends with $, like ^[0-9]{17}$.";
    expect(validateRule("id_formats", { ...rule, esi: "[0-9]{17}" })).toEqual({ esi: message });
    expect(validateRule("id_formats", { ...rule, epf: "^[A-Z{5}$" })).toEqual({ epf: message });
    expect(validateRule("id_formats", { ...rule, pt: "^" + "A".repeat(200) + "$" })).toEqual({ pt: message });
  });
});

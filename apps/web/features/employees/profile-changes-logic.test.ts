// IMP-143 (HR-008): the checks and words of the profile change screens. Fictional data only.
import { describe, expect, it } from "vitest";
import {
  FIELD_LABEL,
  askHrTicket,
  changeNoun,
  changeSummary,
  changeTitle,
  contactPatch,
  statusText,
  validateBank,
  validateContact,
  validatePan,
} from "./profile-changes-logic";

const bank = {
  bankName: "Test Bank",
  branchName: "",
  accountNumber: "000077779054",
  confirmNumber: "000077779054",
  ifsc: "test0000001",
  accountHolderName: "Asha A",
  accountType: "salary",
  makePrimary: true,
};

describe("profile change checks", () => {
  it("checks the contact fields as the API does", () => {
    expect(validateContact({ mobilePhone: "", personalEmail: "", currentPin: "", emergencyContactPhone: "" })).toEqual({});
    expect(validateContact({ mobilePhone: "12", personalEmail: "asha@", currentPin: "012345", emergencyContactPhone: "abc" })).toEqual({
      mobilePhone: "Enter a phone number of 6 to 20 digits.",
      personalEmail: "Enter an email such as name@example.com.",
      currentPin: "Enter the six-digit PIN code.",
      emergencyContactPhone: "Enter a phone number of 6 to 20 digits.",
    });
  });

  it("sends only the contact fields that changed, a cleared one as null", () => {
    const before = { mobilePhone: "+91 90000 00001", personalEmail: null, currentCity: "Chennai" };
    expect(contactPatch(before, { mobilePhone: "+91 90000 00001", personalEmail: " asha@example.org ", currentCity: "" })).toEqual({
      personalEmail: "asha@example.org",
      currentCity: null,
    });
  });

  it("checks a new bank account: required fields, digits, the confirmation and the IFSC", () => {
    expect(validateBank(bank)).toEqual({});
    expect(validateBank({ ...bank, bankName: " ", accountNumber: "12a", confirmNumber: "12", ifsc: "HDFC1234", accountHolderName: "", accountType: "" })).toEqual({
      bankName: "Enter the bank's name.",
      accountNumber: "Enter 9 to 18 digits.", // D-28 (1) (Z-43b0) replaced 4 to 34 digits
      confirmNumber: "The account numbers don't match.",
      ifsc: "That doesn't look like a valid IFSC.",
      accountHolderName: "Enter the name as per the bank.",
      accountType: "Choose the account type.",
    });
  });

  // Z-43b0 (D-28 (1)): 9 to 18 digits, the ends included.
  it("takes 9 to 18 digits for an account number", () => {
    for (const n of ["12345678", "1234567890123456789"]) expect(validateBank({ ...bank, accountNumber: n, confirmNumber: n }).accountNumber).toBe("Enter 9 to 18 digits.");
    for (const n of ["123456789", "123456789012345678"]) expect(validateBank({ ...bank, accountNumber: n, confirmNumber: n }).accountNumber).toBeUndefined();
  });

  it("accepts only an individual's PAN, in any case", () => {
    expect(validatePan("abcpa1234z")).toBeUndefined();
    expect(validatePan("ABCFA1234Z")).toBe("Enter an individual's PAN, such as ABCPN3412K.");
    expect(validatePan("")).toBe("Enter the new PAN.");
  });
});

describe("profile change words", () => {
  it("names every field the server can list", () => {
    expect(FIELD_LABEL.permanentAddress).toBe("Permanent address");
    expect(FIELD_LABEL.reportingManager).toBe("Reporting manager");
    expect(FIELD_LABEL.bankAccount).toBe("Bank account");
  });

  it("describes a request masked, never in full", () => {
    const account = {
      changeType: "bank_account" as const,
      bankAccount: { bankName: "Test Bank", branchName: null, accountNumberLast4: "9054", ifsc: "TEST0000001", accountHolderName: "Asha A", accountType: "salary" as const, makePrimary: true },
      panMasked: null,
    };
    expect(changeTitle(account)).toBe("New bank account");
    expect(changeSummary(account)).toBe("Test Bank · account ending 9054 · TEST0000001 · salary · to be primary");
    const pan = { changeType: "pan" as const, bankAccount: null, panMasked: "•••••1234Z" };
    expect(changeTitle(pan)).toBe("PAN correction");
    expect(changeNoun(account)).toBe("bank change");
    expect(changeNoun(pan)).toBe("PAN correction");
    expect(changeSummary(pan)).toBe("PAN •••••1234Z");
  });

  it("says where a request stands", () => {
    expect(statusText("pending")).toBe("Waiting for approval");
    expect(statusText("approved")).toBe("Approved");
    expect(statusText("rejected")).toBe("Not approved");
    expect(statusText("cancelled")).toBe("Cancelled");
  });

  it("asks HR to change a field without sending any value", () => {
    const t = askHrTicket("permanentAddress");
    expect(t).toEqual({
      category: "hr",
      priority: "normal",
      subject: "Profile change: Permanent address",
      details: "Please change my permanent address on my employee record.",
    });
    expect(askHrTicket("legalName").details).toBe("Please change my legal name on my employee record.");
    expect(askHrTicket("pan").details).toBe("Please change my PAN on my employee record.");
  });
});

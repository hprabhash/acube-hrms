// Fictional notification settings for the component tests (IMP-136).
export const template = (notificationType: string, over: Record<string, unknown> = {}) => ({
  notificationType,
  category: "payroll",
  group: "Payroll",
  name: "Payslip ready",
  trigger: "When a payroll run is marked paid",
  subject: "Your payslip is ready",
  intro: "Hi {first_name}, your new payslip is ready.",
  defaultSubject: "Your payslip is ready",
  defaultIntro: "Hi {first_name}, your new payslip is ready.",
  enabled: true,
  mandatory: false,
  edited: false,
  ...over,
});

export const settings = (over: Record<string, unknown> = {}) => ({
  categories: ["approvals", "payroll", "system", "announcements", "helpdesk"].map((category) => ({ category, enabled: category !== "helpdesk" })),
  templates: [
    template("leave.requested", { category: "approvals", group: "Leave & attendance", name: "Leave request", trigger: "To the approver when someone applies for leave or work from home", subject: "A leave request is waiting for you", intro: "Hi {first_name}, a leave request at {company} is waiting for your decision.", defaultSubject: "A leave request is waiting for you", defaultIntro: "Hi {first_name}, a leave request at {company} is waiting for your decision." }),
    template("payroll.payslip_ready", { subject: "Your payslip is ready, {first_name}", edited: true }),
    template("loan.approved", { name: "Loan approved", trigger: "When payroll approves a loan or advance", enabled: false, edited: true, subject: "Your loan request was approved", intro: "Hi {first_name}, your loan request was approved.", defaultSubject: "Your loan request was approved", defaultIntro: "Hi {first_name}, your loan request was approved." }),
    template("exit.confirmed", { category: "system", group: "Onboarding & exit", name: "Exit confirmed", trigger: "When HR confirms an exit case", mandatory: true, subject: "Your exit was confirmed", intro: "Hi {first_name}, your exit at {company} was confirmed.", defaultSubject: "Your exit was confirmed", defaultIntro: "Hi {first_name}, your exit at {company} was confirmed." }),
  ],
  placeholders: ["{first_name}", "{company}", "{link}"],
  outgoingEmail: { delivery: "console" },
  reportAttachments: false,
  ...over,
});

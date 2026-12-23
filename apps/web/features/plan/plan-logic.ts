// Z-50b (owner decision D-33; IMP-360): the admins' banners for the company's trial and seats, set
// by a platform administrator. A reminder in the trial's last seven days, a warning through the 14
// days of grace (D-33 (3)), the read-only notice after, and a warning at 90% of the seats (D-33 (4)).
import type { Schemas } from "@acube/api-client";

export type Plan = Schemas["OrganizationPlan"];
export type PlanNotice = { tone: "info" | "warning" | "error"; title: string; detail: string };

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const day = (d: string) => DAY.format(new Date(`${d}T00:00:00Z`));
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

/** The notices for the plan on the company's date today (YYYY-MM-DD). */
export function planNotices(plan: Plan, today: string): PlanNotice[] {
  const out: PlanNotice[] = [];
  if (plan.state === "trial" && plan.trialEndsOn && plan.trialEndsOn <= addDays(today, 7))
    out.push({ tone: "info", title: `Your trial ends on ${day(plan.trialEndsOn)}`, detail: "Ask your ACUBE contact to extend it or move to a paid plan. Nothing changes until then." });
  if (plan.state === "grace" && plan.trialEndsOn && plan.graceEndsOn)
    out.push({
      tone: "warning",
      title: `Your trial ended on ${day(plan.trialEndsOn)}`,
      detail: `From ${day(addDays(plan.graceEndsOn, 1))} the company becomes read-only: people can sign in, view and download, but nothing new can be added. Ask your ACUBE contact to extend the trial.`,
    });
  if (plan.state === "read_only")
    out.push({
      tone: "error",
      title: "Your company is read-only",
      detail: `The trial ended${plan.trialEndsOn ? ` on ${day(plan.trialEndsOn)}` : ""}. People can sign in, view and download; nothing else can change until your ACUBE contact extends the trial.`,
    });
  if (plan.seatLimit != null && plan.seatsUsed * 10 >= plan.seatLimit * 9)
    out.push({
      tone: "warning",
      title: plan.seatsUsed >= plan.seatLimit ? `All ${plan.seatLimit} seats used` : `${plan.seatsUsed} of ${plan.seatLimit} seats used`,
      detail: "At the limit no one new can be added. Ask your ACUBE contact to raise it.",
    });
  return out;
}

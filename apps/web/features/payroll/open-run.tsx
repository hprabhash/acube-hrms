"use client";
// Opening a payroll run (PAY-005): the month's run, or an off-cycle run for one-time pay
// outside it (IMP-092; the design's "Off-cycle" button), which payroll names. The API
// refuses a second monthly run for a month and a run before settings exist. A monthly run's pay
// date may be left to the payroll settings' rule (IMP-163; the last working day by default).
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ApiClient } from "@acube/api-client";
import { FormDialog, TextField } from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { openRun, runRefusal, type PayrollRun } from "./payroll-client";

export const lastDay = (period: string) => {
  const [y, m] = period.split("-").map(Number);
  return `${period}-${String(new Date(Date.UTC(y!, m!, 0)).getUTCDate()).padStart(2, "0")}`;
};

export function OpenRunDialog({
  api,
  suggested,
  offCycle,
  onClose,
}: {
  api: ApiClient;
  suggested: string;
  offCycle: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [period, setPeriod] = useState(suggested);
  // A monthly run may leave the pay date to the payroll settings' rule (IMP-163).
  const [payDate, setPayDate] = useState(offCycle ? lastDay(suggested) : "");
  const [errors, setErrors] = useState<{ label?: string; period?: string; payDate?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: typeof errors = {};
    const name = label.trim();
    if (offCycle && (name.length < 3 || name.length > 80)) e.label = "Name the run, in 3 to 80 characters.";
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) e.period = "Choose the month.";
    if (payDate === "" && offCycle) e.payDate = "Choose the pay date.";
    else if (payDate !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(payDate)) e.payDate = "Choose the pay date.";
    else if (payDate !== "" && payDate < `${period}-01`) e.payDate = "The pay date can't be before the month starts.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const r = await openRun(api, offCycle ? { period, payDate, kind: "off_cycle", label: name } : payDate ? { period, payDate } : { period });
    setBusy(false);
    if (r.kind === "ok") {
      router.push(`/payroll/runs/${(r.data as PayrollRun).id}`);
      return;
    }
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      setErrors({
        label: r.fields.label ? "Name the run, in 3 to 80 characters." : undefined,
        period: r.fields.period ? "Choose a month." : undefined,
        payDate: r.fields.payDate ? "The pay date must fall in the month or the month after." : undefined,
      });
      return;
    }
    setProblem((r.kind === "conflict" || r.kind === "forbidden" ? runRefusal(r.code) : "") || failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={offCycle ? "Open an off-cycle run" : "Open a payroll run"}
      description={
        offCycle
          ? "For a bonus or a correction outside the monthly run. Add the people and amounts, then compute and approve it like any run."
          : "Everyone employed on some day of the month is included. You can add this month's changes before computing."
      }
      submitLabel="Open run"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      {offCycle && (
        <TextField
          label="Name"
          value={label}
          error={errors.label}
          maxLength={80}
          hint="Shown on payslips, for example “Diwali bonus”."
          onChange={(e) => setLabel(e.target.value)}
          required
        />
      )}
      <TextField
        label="Month"
        type="month"
        value={period}
        error={errors.period}
        hint={offCycle ? "Its tax is worked out in this month's tax year." : undefined}
        onChange={(e) => {
          setPeriod(e.target.value);
          if (offCycle && /^\d{4}-\d{2}$/.test(e.target.value)) setPayDate(lastDay(e.target.value));
        }}
        required
      />
      <TextField
        label={offCycle ? "Pay date" : "Pay date (optional)"}
        type="date"
        value={payDate}
        error={errors.payDate}
        hint={
          offCycle
            ? "The day the money reaches bank accounts."
            : "The day the money reaches bank accounts. Leave it empty and the payroll settings' rule sets it: the last working day of the month by default."
        }
        onChange={(e) => setPayDate(e.target.value)}
        required={offCycle}
      />
    </FormDialog>
  );
}

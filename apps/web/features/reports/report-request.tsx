"use client";
// "Missing a report? Request" (UX-E-414; Reports.dc.html L2269-2271; D-81, owner 2026-12-27): the
// request goes to the help desk as a ticket in the Reports queue, so it is followed there with the
// queue's statuses and notifications. The design's "replies within 2 working days" has no source, so
// no response time is promised.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { FormDrawer, Segmented, TextAreaField } from "@/components/app/form-drawer";
import { goToSignIn } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { raiseTicket } from "@/features/helpdesk/helpdesk-client";

const HOW_OFTEN = ["Once", "Weekly", "Monthly", "Quarterly"] as const;
type HowOften = (typeof HOW_OFTEN)[number];

/** The ticket's subject: the need's first line, cut to the subject's 150 characters. */
function subjectOf(what: string): string {
  const first = what.trim().split(/\r?\n/)[0]!.trim();
  const s = `Report request: ${first}`;
  return s.length <= 150 ? s : `${s.slice(0, 149)}…`;
}

export function ReportRequestDrawer({ api, onClose }: { api: ApiClient; onClose: () => void }) {
  const router = useRouter();
  const [what, setWhat] = useState("");
  const [why, setWhy] = useState("");
  const [often, setOften] = useState<HowOften | "">("");
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function send() {
    setProblem(null);
    if (what.trim().length < 3) return setError("Say what the report should show.");
    setError(undefined);
    const details = [
      `What I need to see:\n${what.trim()}`,
      why.trim() ? `The decision it helps with:\n${why.trim()}` : "",
      often ? `How often: ${often}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    setBusy(true);
    const r = await raiseTicket(api, { category: "reports", priority: "normal", subject: subjectOf(what), details });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(failMessage(r));
    onClose();
    toasts.success({
      title: "Request sent",
      description: `Ticket ${r.data.ticket.number} in the Reports queue. Follow it under Help desk.`,
      actions: [{ label: "View", onClick: () => router.push("/helpdesk") }],
    });
  }

  return (
    <FormDrawer
      title="Request a custom report"
      description="Sent as a help desk ticket in the Reports queue; you follow it under Help desk."
      submitLabel="Send request"
      submitIcon={<Send aria-hidden="true" className="size-4" />}
      busy={busy}
      problem={problem}
      onClose={onClose}
      onSubmit={() => void send()}
    >
      <TextAreaField
        label="What do you need to see?"
        required
        value={what}
        onChange={setWhat}
        error={error}
        maxLength={2000}
        placeholder="For example, overtime hours by project and branch, monthly"
      />
      <TextAreaField label="What decision will it help with?" value={why} onChange={setWhy} maxLength={2000} />
      <Segmented label="How often" value={often} options={HOW_OFTEN.map((v) => ({ value: v, label: v }))} onChange={setOften} />
    </FormDrawer>
  );
}

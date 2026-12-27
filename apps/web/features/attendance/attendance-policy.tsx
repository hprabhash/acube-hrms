"use client";
// The attendance policy (UX-C-032; owner decision D-82, 2026-12-27; IMP-401). The design's "Download
// policy" in the attendance headers: HR picks a published policy in Shifts & rules, and the attendance
// pages link its version in force, read in Policies when it has chapters and downloaded as a PDF, to
// whoever may read it there. Nothing is shown when there is none to read.
import { useState } from "react";
import Link from "next/link";
import type { ApiClient } from "@acube/api-client";
import { BookOpen, Check, Download } from "lucide-react";
import { Busy, SelectField, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { myPolicies } from "@/features/policies/policies-client";
import { useVersionPdf } from "@/features/policies/handbook-reader";
import { getAttendancePolicy, setAttendancePolicy, type AttendanceSettings } from "./attendance-client";

const openInTab = (url: string) => window.open(url, "_blank", "noopener,noreferrer") ?? window.location.assign(url);

/** Read policy and Download policy for the attendance headers; nothing until one is linked. */
export function AttendancePolicyActions({ api, openUrl = openInTab }: { api: ApiClient; openUrl?: (url: string) => void }) {
  const [state] = useLoad(() => getAttendancePolicy(api), [api]);
  const p = state.kind === "ok" ? state.data.policy : null;
  const pdf = useVersionPdf(api, p?.documentId ?? "", openUrl);
  if (!p) return null;
  const version = { id: p.versionId, label: p.label, versionNumber: p.versionNumber, chapterCount: p.chapterCount, file: p.fileId ? ({ id: p.fileId } as never) : null };
  return (
    <>
      {p.chapterCount > 0 && (
        <Link href={`/policies?document=${p.documentId}`} className={buttonClass} aria-label={`Read policy: ${p.title}, the attendance policy`}>
          <BookOpen aria-hidden="true" className="size-4" />
          Read policy
        </Link>
      )}
      <button
        type="button"
        className={buttonClass}
        disabled={pdf.busy != null}
        aria-label={`Download policy: ${p.title}, the attendance policy, as a PDF`}
        onClick={() => void pdf.download(version, p.title)}
      >
        <Busy busy={pdf.busy != null} label="Downloading…" icon={Download}>
          Download policy
        </Busy>
      </button>
    </>
  );
}

/** HR's choice of the attendance policy in Shifts & rules, from the published policies they can read. */
export function AttendancePolicySetting({
  api,
  settings,
  canManage,
  onSaved,
}: {
  api: ApiClient;
  settings: AttendanceSettings;
  canManage: boolean;
  onSaved: () => void;
}) {
  const current = settings.policyDocument ?? null;
  const [docs] = useLoad(() => myPolicies(api), [api]);
  const [choice, setChoice] = useState(current?.id ?? "");
  const [busy, setBusy] = useState(false);
  const options = docs.kind === "ok" ? docs.data.data.map((d) => ({ value: d.id, label: d.title })) : [];
  // The chosen one stays listed though the feed no longer shows it (archived since).
  if (current && !options.some((o) => o.value === current.id)) options.unshift({ value: current.id, label: current.archived ? `${current.title} (archived)` : current.title });
  async function save() {
    setBusy(true);
    const r = await setAttendancePolicy(api, choice || null);
    setBusy(false);
    if (r.kind === "ok") {
      toasts.success({ title: "Attendance policy saved", description: choice ? "The attendance pages link it for everyone who may read it." : "The attendance pages link no policy." });
      onSaved();
    } else toasts.error({ title: "Couldn't save the attendance policy", description: r.kind === "invalid" ? "Choose a published policy that is not archived." : failMessage(r) });
  }
  return (
    <section aria-labelledby="att-policy-h" className={cn(cardClass, "grid min-w-0 content-start gap-3 p-5")}>
      <h2 id="att-policy-h" className="text-[15px] font-semibold text-ac-fg">
        Attendance policy
      </h2>
      <p className="text-[13px] text-ac-muted">
        The policy the attendance pages link as Read policy and Download policy, for everyone who may read it in Policies. Publish it in Policies first.
      </p>
      {current?.archived && <p className="text-[13px] font-medium text-ac-warning">{current.title} is archived: the attendance pages link nothing until you choose another.</p>}
      {canManage ? (
        <>
          <SelectField
            label="Policy"
            value={choice}
            disabled={docs.kind === "loading"}
            onChange={(e) => setChoice(e.target.value)}
            options={[{ value: "", label: docs.kind === "loading" ? "Loading policies…" : "None" }, ...options]}
          />
          <button type="button" className={cn(primaryClass, "justify-self-start")} disabled={busy || choice === (current?.id ?? "")} onClick={() => void save()}>
            <Busy busy={busy} label="Saving…" icon={Check}>
              Save
            </Busy>
          </button>
        </>
      ) : (
        <p className="text-[13px] font-semibold text-ac-fg">{current ? current.title : "None"}</p>
      )}
    </section>
  );
}

"use client";
// Profile changes (IMP-143; HR-008). Spec: IMPLEMENTATION_DECISIONS.md, "IMP-142 and IMP-143".
// - Contact details: the person edits the server's self-edit list at once (matrix "V E o" wins
//   over the design's "Send to HR"; IMP-074). The modal saves with the profile's version.
// - Held by HR: the server's hrOwned list. "Ask HR to change" files a help desk ticket naming
//   the field, never its value (the IMP-134 pattern).
// - Bank account and PAN: change requests decided by an approver. The bank drawer has no
//   "Payment mode" and adds a confirm-number field (IMP-074). The proof is one of the person's
//   own documents, chosen from Documents; nothing here uploads. Messages never promise a
//   payroll month. Numbers are shown masked; the full value is never kept on screen.
// - The approver's review sheet: masked "On file now" and "Requested", a reveal for a reason
//   (audited by the API), then Approve or Reject. Fictional data only in tests; no Aadhaar.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ApiClient } from "@acube/api-client";
import { Lock, Check } from "lucide-react";
import {
  Busy,
  ErrorState,
  FormDialog,
  LoadingRows,
  SelectField,
  StatusPill,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { goToSignIn, type Loaded } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import { raiseTicket } from "@/features/helpdesk/helpdesk-client";
import {
  downloadLink,
  listDocuments,
  type DocumentType,
  type EmployeeDocument,
} from "@/features/files/documents-client";
import { isWebUrl } from "@/features/files/file-parts";
import { ChoiceField, Drawer } from "@/features/projects/directory-forms";
import { decide, type ApprovalRequest } from "@/features/leave/leave-client";
import type { MyProfile } from "./employees-client";
import { ScrollRegion, tdClass, thClass } from "./employees";
import {
  cancelMyChangeRequest,
  createMyChangeRequest,
  revealChangeRequest,
  updateMyContact,
  type ChangeRequest,
  type ProfileField,
} from "./profile-changes-client";
import { SuggestField } from "@/features/organization/list-suggestions";
import {
  DETAIL_LABEL,
  FIELD_LABEL,
  GENDER_LABEL,
  addressLine,
  askHrTicket,
  detailBody,
  detailFieldOf,
  detailValue,
  fullName,
  validateDetail,
  type DetailDraft,
  changeNoun,
  changeSummary,
  changeTitle,
  contactPatch,
  dash,
  statusText,
  validateBank,
  validateContact,
  validatePan,
  type BankDraft,
  type ContactDraft,
} from "./profile-changes-logic";

type Errors = Record<string, string>;

/** The self-edit fields in the order the form shows them. */
const CONTACT_FIELDS: {
  key: keyof ContactDraft & ProfileField;
  type?: string;
  max: number;
  full?: boolean;
}[] = [
  { key: "preferredName", max: 100 },
  { key: "mobilePhone", type: "tel", max: 20 },
  { key: "personalEmail", type: "email", max: 320, full: true },
  { key: "currentAddress", max: 500, full: true },
  { key: "currentCity", max: 100 },
  { key: "currentPin", max: 6 },
  { key: "emergencyContactName", max: 200 },
  { key: "emergencyContactRelation", max: 50 },
  { key: "emergencyContactPhone", type: "tel", max: 20 },
];

function Rows({ rows, empty }: { rows: [string, ReactNode][]; /** What a missing value says. */ empty: string }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-4 px-5 py-5 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map(([k, v]) => (
        <div key={k} className="grid min-w-0 grid-cols-1 gap-0.5">
          <dt className="text-[12px] text-ac-muted">{k}</dt>
          <dd className={cn("text-[14px] break-words", v === "—" ? "text-ac-muted" : "text-ac-fg")}>{v === "—" ? empty : v}</dd>
        </div>
      ))}
    </dl>
  );
}

function SectionHead({
  id,
  title,
  note,
  action,
}: {
  id: string;
  title: string;
  note?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ac-border px-5 py-4">
      <div className="grid min-w-0 flex-1 basis-[220px] gap-0.5">
        <h3 id={id} className="text-[15px] font-semibold text-ac-fg">
          {title}
        </h3>
        {note && <p className="text-[12px] text-ac-muted">{note}</p>}
      </div>
      {action}
    </div>
  );
}

// ---- Contact details (own) ----

export function ContactCard({
  api,
  profile,
  etag,
  onSaved,
}: {
  api: ApiClient;
  profile: MyProfile;
  etag?: string;
  onSaved: (next: MyProfile, etag?: string) => void;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const c = profile.contact;
  const editable = new Set(profile.editable ?? []);
  const fields = CONTACT_FIELDS.filter((f) => editable.has(f.key));
  const emergency = [
    c?.emergencyContactName,
    c?.emergencyContactRelation ? `(${c.emergencyContactRelation})` : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <section aria-labelledby={id} className={cn(cardClass, "min-w-0")}>
      <SectionHead
        id={id}
        title="Contact details"
        note={
          fields.length
            ? "You change these yourself; each change is recorded in the audit log."
            : undefined
        }
        action={
          fields.length ? (
            <button
              type="button"
              className={buttonClass}
              aria-label="Edit contact details"
              onClick={() => setEditing(true)}
            >
              Edit
            </button>
          ) : undefined
        }
      />
      <Rows
        empty="Not added yet"
        rows={[
          ["Preferred name", dash(profile.employee?.preferredName)],
          ["Mobile", dash(c?.mobilePhone)],
          ["Personal email", dash(c?.personalEmail)],
          [
            "Current address",
            addressLine(c?.currentAddress, c?.currentCity, c?.currentPin),
          ],
          [
            "Emergency contact",
            dash(
              [emergency, c?.emergencyContactPhone].filter(Boolean).join(" · "),
            ),
          ],
        ]}
      />
      {editing && (
        <ContactDialog
          api={api}
          profile={profile}
          etag={etag}
          fields={fields}
          onClose={() => setEditing(false)}
          onSaved={(next, tag) => {
            setEditing(false);
            onSaved(next, tag);
          }}
        />
      )}
    </section>
  );
}

function ContactDialog({
  api,
  profile,
  etag,
  fields,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  profile: MyProfile;
  etag?: string;
  fields: typeof CONTACT_FIELDS;
  onClose: () => void;
  onSaved: (next: MyProfile, etag?: string) => void;
}) {
  const before: Record<string, string | null> = {};
  for (const f of fields)
    before[f.key] =
      f.key === "preferredName"
        ? (profile.employee?.preferredName ?? null)
        : ((profile.contact as Record<string, string | null> | null)?.[f.key] ??
          null);
  const [draft, setDraft] = useState<ContactDraft>(() =>
    Object.fromEntries(fields.map((f) => [f.key, before[f.key] ?? ""])),
  );
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    setProblem(null);
    const e = validateContact(draft);
    setErrors(e);
    if (Object.keys(e).length) return;
    const body = contactPatch(before, draft);
    if (Object.keys(body).length === 0) return onClose();
    if (!etag)
      return setProblem(
        "Your details can't be edited right now. Refresh the page.",
      );
    setBusy(true);
    const r = await updateMyContact(api, etag, body);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved(r.data, r.etag);
    if (r.kind === "stale")
      return setProblem(
        "Your details changed since you opened it. Close this, refresh the page and edit again.",
      );
    if (r.kind === "invalid") {
      const next: Errors = {};
      for (const ptr of Object.keys(r.fields))
        if (fields.some((f) => f.key === ptr))
          next[ptr] =
            `Check the ${FIELD_LABEL[ptr as ProfileField].toLowerCase()}.`;
      setErrors(next);
      if (!Object.keys(next).length) setProblem(failMessage(r));
      return;
    }
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Edit contact details"
      description="Saved at once and recorded in the audit log."
      submitLabel="Save changes"
      busy={busy}
      problem={problem}
      onSubmit={() => void save()}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => (
          <TextField
            key={f.key}
            className={f.full ? "sm:col-span-2" : undefined}
            label={`${FIELD_LABEL[f.key]} (optional)`}
            type={f.type ?? "text"}
            inputMode={f.key.endsWith("Pin") ? "numeric" : undefined}
            maxLength={f.max}
            value={draft[f.key] ?? ""}
            error={errors[f.key]}
            onChange={(e) =>
              setDraft((x) => ({ ...x, [f.key]: e.target.value }))
            }
          />
        ))}
      </div>
    </FormDialog>
  );
}

// ---- Held by HR ----

export function HrOwnedCard({
  api,
  profile,
  onSent,
}: {
  api: ApiClient;
  profile: MyProfile;
  onSent: (text: string) => void;
}) {
  const id = useId();
  const [asking, setAsking] = useState(false);
  const owned = profile.hrOwned ?? [];
  const x = profile.employee;
  const c = profile.contact;
  const p = x?.position;
  const value: Partial<Record<ProfileField, string>> = {
    employeeCode: dash(x?.employeeCode),
    workEmail: dash(x?.workEmail),
    position: p
      ? `${p.designation.name} · ${p.department.name} · ${p.branch.name}`
      : "—",
    reportingManager: dash(p?.reportingManager?.displayName),
    permanentAddress: addressLine(
      c?.permanentAddress,
      c?.permanentCity,
      c?.permanentPin,
    ),
  };
  const rows = owned
    .filter((f) => value[f] !== undefined)
    .map((f): [string, ReactNode] => [FIELD_LABEL[f], value[f]]);
  return (
    <section aria-labelledby={id} className={cn(cardClass, "min-w-0")}>
      <SectionHead
        id={id}
        title="Held by HR"
        note={
          <span className="inline-flex items-start gap-1.5">
            <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            Only HR changes these. To correct one, ask HR: a new name, date of
            birth, gender or permanent address goes with its value for HR to
            approve; for the others HR gets a help desk ticket naming the field.
          </span>
        }
        action={
          <button
            type="button"
            className={buttonClass}
            onClick={() => setAsking(true)}
          >
            Ask HR to change
          </button>
        }
      />
      {rows.length > 0 && <Rows rows={rows} empty="Not on record" />}
      <p className="border-t border-ac-border px-5 py-3 text-[12px] text-ac-muted">
        {`Also held by HR: ${owned
          .filter((f) => value[f] === undefined)
          .map((f) => FIELD_LABEL[f].toLowerCase())
          .join(", ")}.`}
      </p>
      {asking && (
        <AskHrDialog
          api={api}
          fields={owned}
          onClose={() => setAsking(false)}
          onSent={(text) => {
            setAsking(false);
            onSent(text);
          }}
        />
      )}
    </section>
  );
}

/** Asking HR to change a field HR holds. The Held by HR card and the hero's "Request a change"
 * (UX-B-022) both open it. */
export function AskHrDialog({
  api,
  fields,
  onClose,
  onSent,
}: {
  api: ApiClient;
  fields: readonly ProfileField[];
  onClose: () => void;
  onSent: (text: string) => void;
}) {
  const [field, setField] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Z-41e (IMP-345): a field the person can vouch for carries its new value, as a change request
  // a records manager approves; the others stay a ticket naming the field.
  const detail = field ? detailFieldOf(field as ProfileField) : null;
  const [draft, setDraft] = useState<DetailDraft>({ firstName: "", middleName: "", lastName: "", birthDate: "", gender: "", address: "", city: "", pin: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [proof, setProof] = useState("");
  const [docs, setDocs] = useState<{ value: string; label: string }[]>([]);
  useEffect(() => {
    if (!detail) return;
    let live = true;
    void listDocuments(api, { kind: "me" }).then((r) => {
      if (live && r.kind === "ok") setDocs(r.data.filter((d) => d.status !== "rejected").map((d) => ({ value: d.id, label: d.file.originalName })));
    });
    return () => {
      live = false;
    };
  }, [api, detail]);
  const set = (k: keyof DetailDraft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  // Fields the dialog offers: the permanent city and PIN ride with the address.
  const offered = fields.filter((f) => f !== "permanentCity" && f !== "permanentPin");

  async function send() {
    setProblem(null);
    if (!field) return setError("Choose what should change.");
    setError(undefined);
    if (detail) {
      const e = validateDetail(detail, draft);
      setErrors(e);
      if (Object.keys(e).length) return;
      setBusy(true);
      const r = await createMyChangeRequest(api, { changeType: "personal_details", details: detailBody(detail, draft), ...(proof ? { proofDocumentId: proof } : {}) });
      setBusy(false);
      if (r.kind === "signed_out") return goToSignIn();
      if (r.kind === "ok") return onSent("Request sent. HR reviews the new value and you're told when it's decided.");
      if (r.kind === "conflict" && r.code === "already_pending") return setProblem("A request for this field is already waiting. Cancel it first to send a new one.");
      if (r.kind === "conflict" && r.code === "no_approver") return setProblem("Nobody can approve this yet. Ask HR to give someone the employee records permission.");
      if (r.kind === "invalid" && r.fields["details/birthDate"]) return setErrors({ birthDate: "Enter a date of birth before your joining date." });
      return setProblem(failMessage(r));
    }
    setBusy(true);
    const r = await raiseTicket(api, askHrTicket(field as ProfileField));
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      const number = (r.data as { number?: string }).number;
      return onSent(
        `Request sent. HR will pick it up in the help desk${number ? ` as ${number}` : ""}.`,
      );
    }
    setProblem(failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Ask HR to change"
      description={
        detail
          ? "HR sees the new value beside the one on file and approves it; your record changes then."
          : "HR gets a help desk ticket naming the field, and contacts you for the new value."
      }
      submitLabel="Send to HR"
      busy={busy}
      problem={problem}
      onSubmit={() => void send()}
    >
      <SelectField
        label="What should change"
        value={field}
        error={error}
        onChange={(e) => (setField(e.target.value), setErrors({}), setProblem(null))}
        options={[
          { value: "", label: "Choose a field" },
          ...offered.map((f) => ({ value: f, label: FIELD_LABEL[f] })),
        ]}
      />
      {detail === "legal_name" && (
        <>
          <TextField label="First name" value={draft.firstName} error={errors.firstName} maxLength={100} onChange={set("firstName")} />
          <TextField label="Middle name (optional)" value={draft.middleName} maxLength={100} onChange={set("middleName")} />
          <TextField label="Last name" value={draft.lastName} error={errors.lastName} maxLength={100} onChange={set("lastName")} />
        </>
      )}
      {detail === "birth_date" && <TextField label="Date of birth" type="date" value={draft.birthDate} error={errors.birthDate} onChange={set("birthDate")} />}
      {detail === "gender" && (
        <SelectField
          label="Gender"
          value={draft.gender}
          error={errors.gender}
          onChange={set("gender")}
          options={[{ value: "", label: "Choose" }, ...Object.entries(GENDER_LABEL).map(([value, label]) => ({ value, label }))]}
        />
      )}
      {detail === "permanent_address" && (
        <>
          <TextField label="Address" value={draft.address} error={errors.address} maxLength={500} onChange={set("address")} />
          <TextField label="City" value={draft.city} error={errors.city} maxLength={100} onChange={set("city")} />
          <TextField label="PIN code" inputMode="numeric" value={draft.pin} error={errors.pin} maxLength={6} onChange={set("pin")} />
        </>
      )}
      {detail && (
        <SelectField
          label="Proof (optional)"
          value={proof}
          hint="One of your documents in Documents, such as an address proof or a certificate."
          onChange={(e) => setProof(e.target.value)}
          options={[{ value: "", label: "No proof attached" }, ...docs]}
        />
      )}
    </FormDialog>
  );
}

// ---- Change requests (own) ----

/** What a refused change request means for the person. */
function requestProblem(f: Fail, kind: "bank" | "pan"): string {
  if (f.kind === "conflict" && f.code === "already_pending")
    return kind === "bank"
      ? "You already have a bank change waiting. Cancel it to send another."
      : "You already have a PAN correction waiting. Cancel it to send another.";
  if (f.kind === "conflict" && f.code === "no_approver")
    return "Nobody can approve this yet. Ask HR to give someone the right to approve bank and PAN changes.";
  if (f.kind === "conflict" && f.code === "no_employee_record")
    return "Your account is not linked to an employee record. Ask HR to link it.";
  return failMessage(f);
}

/** The person's own proof documents of one type, not rejected, for the proof choice. */
function useProofs(api: ApiClient, type: DocumentType) {
  const [docs, setDocs] = useState<EmployeeDocument[] | "failed" | null>(null);
  useEffect(() => {
    let live = true;
    void listDocuments(api, { kind: "me" }).then((r) => {
      if (live)
        setDocs(
          r.kind === "ok"
            ? r.data.filter(
                (d) => d.documentType === type && d.status !== "rejected",
              )
            : "failed",
        );
    });
    return () => {
      live = false;
    };
  }, [api, type]);
  return docs;
}

function ProofField({
  docs,
  value,
  onChange,
  error,
  what,
}: {
  docs: EmployeeDocument[] | "failed" | null;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  what: string;
}) {
  const list = Array.isArray(docs) ? docs : [];
  return (
    <SelectField
      label="Proof (optional)"
      name="proofDocumentId"
      value={value}
      error={error}
      disabled={docs === null}
      onChange={(e) => onChange(e.target.value)}
      hint={
        docs === "failed"
          ? "Your documents could not be loaded; you can send it without a proof."
          : `Upload ${what} under Documents first, then choose it here.`
      }
      options={[
        {
          value: "",
          label: docs === null ? "Loading your documents…" : "No proof",
        },
        ...list.map((d) => ({
          value: d.id,
          label: `${d.file.originalName}${d.status === "verified" ? " (verified)" : ""}`,
        })),
      ]}
    />
  );
}

const BANK_ORDER = [
  "bankName",
  "branchName",
  "accountNumber",
  "confirmNumber",
  "ifsc",
  "accountHolderName",
  "accountType",
  "proofDocumentId",
];
const BLANK_BANK: BankDraft = {
  bankName: "",
  branchName: "",
  accountNumber: "",
  confirmNumber: "",
  ifsc: "",
  accountHolderName: "",
  accountType: "",
  makePrimary: false,
};

export function BankChangeDrawer({
  api,
  onClose,
  onDone,
}: {
  api: ApiClient;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const [f, setF] = useState<BankDraft>(BLANK_BANK);
  const [proof, setProof] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const docs = useProofs(api, "bank_proof");
  const set = (k: keyof BankDraft) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  function show(e: Errors) {
    setErrors(e);
    const key = BANK_ORDER.find((k) => e[k]);
    if (!key) return;
    const el =
      (formRef.current?.querySelector<HTMLElement>(`[name="${key}"]`) ??
        formRef.current?.querySelector<HTMLElement>(
          `[data-field="${key}"] [role="radio"]`,
        ));
    el?.focus();
  }

  async function submit() {
    setProblem(null);
    const e = validateBank(f);
    if (Object.keys(e).length) return show(e);
    setErrors({});
    setBusy(true);
    const r = await createMyChangeRequest(api, {
      changeType: "bank_account",
      bankAccount: {
        bankName: f.bankName.trim(),
        ...(f.branchName.trim() ? { branchName: f.branchName.trim() } : {}),
        accountNumber: f.accountNumber.trim(),
        ifsc: f.ifsc.trim().toUpperCase(),
        accountHolderName: f.accountHolderName.trim(),
        accountType: f.accountType as "savings" | "current" | "salary",
        makePrimary: f.makePrimary,
      },
      ...(proof ? { proofDocumentId: proof } : {}),
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok")
      return onDone(
        "Bank change submitted. Your current account stays in use until it's approved.",
      );
    if (r.kind === "invalid") {
      const next: Errors = {};
      for (const ptr of Object.keys(r.fields)) {
        const k = ptr.split("/").pop()!;
        if (BANK_ORDER.includes(k))
          next[k] =
            k === "ifsc"
              ? "That doesn't look like a valid IFSC."
              : k === "proofDocumentId"
                ? "Choose one of your own bank proofs."
                : "Check this value.";
      }
      if (Object.keys(next).length) return show(next);
    }
    setProblem(requestProblem(r as Fail, "bank"));
  }

  const err = (k: string) => errors[k];
  return (
    <Drawer
      title="Change bank account"
      description="An approver checks it first. Your current account stays in use until then."
      busy={busy}
      submitLabel="Submit for approval"
      busyLabel="Submitting…"
      problem={problem}
      onClose={onClose}
      onSubmit={() => void submit()}
      formRef={formRef}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {/* D-56: the company's bank list as suggestions; free text still allowed. */}
        <SuggestField
          api={api}
          listKey="banks"
          label="Bank name"
          name="bankName"
          value={f.bankName}
          maxLength={100}
          onChange={set("bankName")}
          error={err("bankName")}
        />
        <TextField
          label="Branch (optional)"
          name="branchName"
          value={f.branchName}
          maxLength={100}
          onChange={set("branchName")}
          error={err("branchName")}
        />
        <TextField
          label="Account number"
          name="accountNumber"
          inputMode="numeric"
          autoComplete="off"
          className="[&_input]:font-mono"
          value={f.accountNumber}
          maxLength={34}
          onChange={set("accountNumber")}
          error={err("accountNumber")}
        />
        <TextField
          label="Confirm account number"
          name="confirmNumber"
          inputMode="numeric"
          autoComplete="off"
          className="[&_input]:font-mono"
          value={f.confirmNumber}
          maxLength={34}
          onChange={set("confirmNumber")}
          error={err("confirmNumber")}
        />
        <TextField
          label="IFSC"
          name="ifsc"
          autoComplete="off"
          className="[&_input]:font-mono [&_input]:uppercase"
          value={f.ifsc}
          maxLength={11}
          hint="11 characters, such as ABCD0123456"
          onChange={set("ifsc")}
          error={err("ifsc")}
        />
        <TextField
          label="Name as per bank"
          name="accountHolderName"
          value={f.accountHolderName}
          maxLength={200}
          onChange={set("accountHolderName")}
          error={err("accountHolderName")}
        />
      </div>
      <ChoiceField
        name="accountType"
        label="Account type"
        value={f.accountType}
        onChange={(v) => setF((x) => ({ ...x, accountType: v }))}
        error={err("accountType")}
        options={[
          { value: "savings", label: "Savings" },
          { value: "current", label: "Current" },
          { value: "salary", label: "Salary" },
        ]}
      />
      <label className="flex items-center gap-2 text-[13px] text-ac-fg">
        <input
          type="checkbox"
          className="size-4 accent-ac-primary"
          checked={f.makePrimary}
          onChange={(e) =>
            setF((x) => ({ ...x, makePrimary: e.target.checked }))
          }
        />
        Make this my primary account for salary
      </label>
      <ProofField
        docs={docs}
        value={proof}
        onChange={setProof}
        error={err("proofDocumentId")}
        what="a cancelled cheque or bank statement (as a bank proof)"
      />
    </Drawer>
  );
}

export function PanChangeDialog({
  api,
  onClose,
  onDone,
}: {
  api: ApiClient;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const [pan, setPan] = useState("");
  const [proof, setProof] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const docs = useProofs(api, "pan_card");
  async function submit() {
    setProblem(null);
    const e = validatePan(pan);
    setErrors(e ? { pan: e } : {});
    if (e) return;
    setBusy(true);
    const r = await createMyChangeRequest(api, {
      changeType: "pan",
      pan: pan.trim().toUpperCase(),
      ...(proof ? { proofDocumentId: proof } : {}),
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok")
      return onDone(
        "PAN correction submitted. The PAN on your record stays until it's approved.",
      );
    if (
      r.kind === "invalid" &&
      Object.keys(r.fields).some((k) => k === "pan" || k === "proofDocumentId")
    ) {
      return setErrors({
        ...(r.fields.pan
          ? { pan: "Enter an individual's PAN, such as ABCPN3412K." }
          : {}),
        ...(r.fields.proofDocumentId
          ? { proofDocumentId: "Choose one of your own PAN cards." }
          : {}),
      });
    }
    setProblem(requestProblem(r as Fail, "pan"));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Request a PAN correction"
      description="An approver checks it before it replaces the PAN on your record."
      submitLabel="Submit for approval"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField
        label="Correct PAN"
        autoComplete="off"
        className="[&_input]:font-mono [&_input]:uppercase"
        maxLength={10}
        value={pan}
        error={errors.pan}
        onChange={(e) => setPan(e.target.value)}
      />
      <ProofField
        docs={docs}
        value={proof}
        onChange={setProof}
        error={errors.proofDocumentId}
        what="your PAN card"
      />
    </FormDialog>
  );
}

export function formatWhen(at: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(at));
}

/** The person's pending requests, each with "Cancel request". */
export function PendingRequests({
  api,
  requests,
  onCancelled,
}: {
  api: ApiClient;
  requests: ChangeRequest[];
  onCancelled: (text: string, ok: boolean) => void;
}) {
  const id = useId();
  const [busy, setBusy] = useState<string | null>(null);
  async function cancel(r: ChangeRequest) {
    setBusy(r.id);
    const x = await cancelMyChangeRequest(api, r.id);
    setBusy(null);
    if (x.kind === "signed_out") return goToSignIn();
    if (x.kind === "ok") return onCancelled("Request cancelled.", true);
    onCancelled(
      x.kind === "conflict"
        ? "This request was already decided or cancelled."
        : failMessage(x),
      false,
    );
  }
  return (
    <section
      aria-labelledby={id}
      className="min-w-0 rounded-xl border border-ac-warning/40 bg-ac-warning-soft"
    >
      <h3 id={id} className="px-5 pt-4 text-[14px] font-semibold text-ac-fg">
        Waiting for approval
      </h3>
      <ul className="grid gap-2 px-5 pt-2 pb-4">
        {requests.map((r) => (
          <li
            key={r.id}
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <p
              id={`${id}-${r.id}`}
              className="min-w-0 text-[13px] break-words text-ac-fg"
            >
              {`${changeTitle(r)}: ${changeSummary(r)}. Sent ${formatWhen(r.requestedAt)}.`}
            </p>
            <button
              type="button"
              className={buttonClass}
              aria-describedby={`${id}-${r.id}`}
              disabled={busy === r.id}
              onClick={() => void cancel(r)}
            >
              <Busy busy={busy === r.id} label="Cancelling…">
                Cancel request
              </Busy>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const STATUS_TONE: Record<ChangeRequest["status"], string> = {
  pending: "pending",
  approved: "approved",
  rejected: "rejected",
  cancelled: "past",
};

export function RequestHistory({
  state,
  retry,
}: {
  state: Loaded<ChangeRequest[]>;
  retry: () => void;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn(cardClass, "min-w-0")}>
      <SectionHead
        id={id}
        title="Requests"
        note="Your bank and PAN change requests, newest first"
      />
      {state.kind === "loading" ? (
        <div className="p-5">
          <LoadingRows rows={2} label="Loading your requests" />
        </div>
      ) : state.kind !== "ok" ? (
        <div className="p-5">
          <ErrorState message={failMessage(state)} onRetry={retry} />
        </div>
      ) : state.data.length === 0 ? (
        <p className="px-5 py-4 text-[13px] text-ac-muted">No change requests yet. A bank account or PAN change you send for approval is listed here.</p>
      ) : (
        <ScrollRegion label="My change requests, scrollable">
          <table
            aria-label="My change requests"
            className="w-full min-w-[640px] border-collapse text-[13px]"
          >
            <thead className="bg-ac-surface-2">
              <tr>
                {["Request", "Details", "Sent", "Status"].map((h) => (
                  <th key={h} scope="col" className={thClass}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ac-border">
              {state.data.map((r) => (
                <tr key={r.id}>
                  <td className={cn(tdClass, "whitespace-nowrap text-ac-fg")}>
                    {changeTitle(r)}
                  </td>
                  <td className={cn(tdClass, "break-words text-ac-fg")}>
                    {changeSummary(r)}
                  </td>
                  <td className={cn(tdClass, "whitespace-nowrap text-ac-fg")}>
                    {formatWhen(r.requestedAt)}
                  </td>
                  <td className={tdClass}>
                    <div className="grid justify-items-start gap-1">
                      <StatusPill
                        status={STATUS_TONE[r.status]}
                        label={statusText(r.status)}
                      />
                      {r.decisionReason && (
                        <span className="text-[12px] break-words text-ac-muted">
                          {r.decisionReason}
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </section>
  );
}

// ---- The approver's review ----

const ACCOUNT_TYPE: Record<string, string> = {
  savings: "Savings",
  current: "Current",
  salary: "Salary",
};

function Side({ title, rows }: { title: string; rows: [string, ReactNode][] }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="min-w-0 rounded-lg border border-ac-border"
    >
      <h3
        id={id}
        className="border-b border-ac-border px-4 py-2 text-[12px] font-semibold tracking-wide text-ac-muted uppercase"
      >
        {title}
      </h3>
      <dl className="grid gap-2 px-4 py-3">
        {rows.map(([k, v]) => (
          <div
            key={k}
            className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-2 text-[13px]"
          >
            <dt className="text-ac-muted">{k}</dt>
            <dd className="break-words text-ac-fg">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const masked = (last4: string) => (
  <span className="font-mono">
    <span className="sr-only">ending </span>
    <span aria-hidden="true">•••• </span>
    {last4}
  </span>
);

/**
 * The attached proof (Codex, IMP-143): opened through the files API's short-lived, audited
 * download link when the approver may read the employee's documents; otherwise says so.
 */
function Proof({ api, change, openUrl }: { api: ApiClient; change: ChangeRequest; openUrl: (url: string) => void }) {
  const [doc, setDoc] = useState<EmployeeDocument | "missing" | "denied" | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const wanted = change.proofDocumentId;
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void listDocuments(api, { kind: "employee", employeeId: change.employee.id }).then((r) => {
      if (!live) return;
      if (r.kind === "ok") setDoc(r.data.find((d) => d.id === wanted) ?? "missing");
      else setDoc(r.kind === "forbidden" ? "denied" : "missing");
    });
    return () => {
      live = false;
    };
  }, [api, change.employee.id, wanted]);
  const text = (s: string) => <p className="text-[13px] text-ac-muted">{s}</p>;
  if (!wanted) return text("No proof attached.");
  if (doc === null) return text("Checking the attached proof…");
  if (doc === "denied") return text("A proof is attached. Opening it needs access to their documents.");
  if (doc === "missing") return text("A proof is attached, but it could not be loaded. Close this and try again.");
  const d = doc;
  async function open() {
    setProblem(null);
    setBusy(true);
    const r = await downloadLink(api, d.file.id);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    // Only an http(s) link is followed (as in Documents, IMP-120).
    if (r.kind === "ok" && isWebUrl(r.data.url)) return openUrl(r.data.url);
    setProblem(r.kind === "ok" || r.kind === "not_found" ? "This file can't be downloaded. Close this and try again." : failMessage(r));
  }
  return (
    <div className="grid justify-items-start gap-1">
      <button type="button" className={buttonClass} disabled={busy} onClick={() => void open()}>
        <Busy busy={busy} label="Opening…">
          {`Open the proof: ${d.file.originalName}`}
        </Busy>
      </button>
      {problem && (
        <p role="alert" className="text-[12px] text-ac-error">
          {problem}
        </p>
      )}
    </div>
  );
}

/**
 * The approver's sheet for one change request (IMP-143): masked old and new, the optional
 * audited reveal, and the decision. Reject hands over to the inbox's reason dialog.
 */
export function ChangeReview({
  api,
  approval,
  change,
  onClose,
  onReject,
  onDone,
  openUrl = (url) => window.location.assign(url),
}: {
  api: ApiClient;
  approval: ApprovalRequest;
  change: ChangeRequest;
  onClose: () => void;
  onReject: () => void;
  onDone: (text: string, ok: boolean) => void;
  /** Where the proof's download link is opened; the link is served as an attachment. */
  openUrl?: (url: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | undefined>();
  const [revealed, setRevealed] = useState<string | null>(null);
  const [revealProblem, setRevealProblem] = useState<string | null>(null);
  const [revealBusy, setRevealBusy] = useState(false);
  const name = change.employee.displayName;
  const bank = change.changeType === "bank_account";
  const now = change.current;
  const b = change.bankAccount;
  // Z-41e: a personal details request has nothing sealed: no reveal, the value on file beside the new one.
  const d = change.details;

  async function reveal() {
    setRevealProblem(null);
    if (reason.trim().length < 3)
      return setReasonError("Give a reason of at least 3 characters.");
    setReasonError(undefined);
    setRevealBusy(true);
    const r = await revealChangeRequest(api, change.id, reason.trim());
    setRevealBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return setRevealed(r.data.value);
    setRevealProblem(
      r.kind === "forbidden"
        ? "You may see it masked only."
        : r.kind === "conflict"
          ? "Only a pending request can be revealed."
          : failMessage(r),
    );
  }

  async function approve() {
    const step = approval.steps.find((s) => s.status === "pending");
    if (!step) return onClose();
    setBusy(true);
    const r = await decide(api, approval.id, step.id, "approve");
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok")
      return onDone(`Approved ${name}'s ${changeNoun(change)}.`, true);
    onDone(
      r.kind === "conflict"
        ? "This request was already decided or withdrawn."
        : failMessage(r),
      false,
    );
  }

  const p = now?.personal;
  const label = d ? DETAIL_LABEL[d.field] : "";
  const onFileDetail: [string, ReactNode][] = !d
    ? []
    : d.field === "legal_name"
      ? [[label, fullName(p?.firstName, p?.middleName, p?.lastName)]]
      : d.field === "birth_date"
        ? [[label, dash(p?.birthDate)]]
        : d.field === "gender"
          ? [[label, p?.gender ? (GENDER_LABEL[p.gender] ?? p.gender) : "—"]]
          : [[label, addressLine(p?.permanentAddress, p?.permanentCity, p?.permanentPin)]];
  const onFile: [string, ReactNode][] = d ? onFileDetail : bank
    ? now?.primaryAccount
      ? [
          ["Bank", dash(now.primaryAccount.bankName)],
          ["Account", masked(now.primaryAccount.accountNumberLast4)],
          [
            "IFSC",
            <span className="font-mono">{now.primaryAccount.ifsc}</span>,
          ],
          ["Name as per bank", now.primaryAccount.accountHolderName],
        ]
      : [["Primary account", "None on file"]]
    : [["PAN", <span className="font-mono">{dash(now?.panMasked)}</span>]];
  const requested: [string, ReactNode][] = d
    ? [[label, detailValue(d)]]
    : bank && b
      ? [
          ["Bank", b.bankName],
          ["Branch", dash(b.branchName)],
          ["Account", masked(b.accountNumberLast4)],
          ["IFSC", <span className="font-mono">{b.ifsc}</span>],
          ["Name as per bank", b.accountHolderName],
          ["Account type", ACCOUNT_TYPE[b.accountType] ?? b.accountType],
          [
            "Salary account",
            b.makePrimary
              ? "Becomes the primary account"
              : "Added as another account",
          ],
        ]
      : [["PAN", <span className="font-mono">{dash(change.panMasked)}</span>]];

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className={cn(drawerClass, "sm:max-w-[520px]")}>
        <div className="grid gap-1 border-b border-ac-border px-5 pt-4 pr-12 pb-3">
          <DialogTitle>
            {d ? `Review ${changeNoun(change)}` : bank ? "Review bank change" : "Review PAN correction"}
          </DialogTitle>
          <DialogDescription>{`${name} · ${change.employee.employeeCode} · sent ${formatWhen(change.requestedAt)}`}</DialogDescription>
        </div>
        <div
          role="region"
          aria-label="Request details"
          tabIndex={0}
          className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset"
        >
          <Side title="On file now" rows={onFile} />
          <Side title="Requested" rows={requested} />
          {change.note && (
            <p className="text-[13px] break-words text-ac-fg">
              <span className="text-ac-muted">Their note: </span>
              {change.note}
            </p>
          )}
          <Proof api={api} change={change} openUrl={openUrl} />
          {!d && (
          <div className="grid gap-2 rounded-lg border border-ac-border p-4">
            {revealed ? (
              <p className="text-[13px] text-ac-fg">
                <span className="text-ac-muted">
                  {bank ? "Full account number: " : "Full PAN: "}
                </span>
                <span className="font-mono">{revealed}</span>
              </p>
            ) : revealing ? (
              <>
                <TextField
                  label="Reason for revealing"
                  value={reason}
                  maxLength={200}
                  error={reasonError}
                  onChange={(e) => setReason(e.target.value)}
                />
                {revealProblem && (
                  <p role="alert" className="text-[12px] text-ac-error">
                    {revealProblem}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={revealBusy}
                    onClick={() => void reveal()}
                  >
                    <Busy busy={revealBusy} label="Revealing…">
                      Reveal
                    </Busy>
                  </button>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] text-ac-muted">
                  Shown masked. Revealing it records your name and reason in the
                  audit log.
                </p>
                <button
                  type="button"
                  className={buttonClass}
                  onClick={() => setRevealing(true)}
                >
                  {bank ? "Reveal the full number" : "Reveal the full PAN"}
                </button>
              </div>
            )}
          </div>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-ac-border px-5 py-3">
          <button
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={onReject}
          >
            Reject
          </button>
          <button
            type="button"
            className={primaryClass}
            disabled={busy}
            onClick={() => void approve()}
          >
            <Busy icon={Check} busy={busy} label="Approving…">
              Approve
            </Busy>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

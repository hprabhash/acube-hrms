"use client";
// My profile (01-02 own view; PORT-002, HR-008, HR-009; Profile.dc.html self view): the signed-in
// person's own record and bank accounts, masked. The hero names them; Overview, Personal and
// Employment show their record. They edit their own contact details at once, ask HR to change what
// HR holds, and send bank account and PAN changes for approval (IMP-143; profile-changes.tsx).
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import type { ApiClient } from "@acube/api-client";
import {
  EmptyState,
  ErrorState,
  LoadingRows,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { Busy } from "@/components/app/busy";
import { Skeleton } from "@/components/ui/skeleton";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Fail, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  getMyProfile,
  getMyProfileStatus,
  listEmployees,
  listMyBankAccounts,
  type EmployeePage,
  type MyProfile,
  type ProfileStrengthItem,
} from "./employees-client";
import {
  KeyValues,
  ScrollRegion,
  tdClass,
  thClass,
  todayISO,
} from "./employees";
import { myMonth } from "@/features/attendance/attendance-client";
import { upcomingHolidays } from "@/features/dashboard/dashboard-logic";
import { myBalances, myRequests, type LeaveRequest } from "@/features/leave/leave-client";
import { listMyHolidays, type Holiday } from "@/features/organization/org-client";
import { BankStatus } from "./bank-status";
import { listMyChangeRequests, updateMyAbout } from "./profile-changes-client";
import {
  BankChangeDrawer,
  ContactCard,
  HrOwnedCard,
  PanChangeDialog,
  PendingRequests,
  RequestHistory,
} from "./profile-changes";
import { MyHero, sectionLabel } from "./profile-header";
import { joinedOn } from "./profile-logic";
import { ProfileOverview, panelActionClass, shiftToday } from "./profile-overview";
import { getSkills } from "./skills-client";

/** The three My profile pages that read the person's own record (Profile.dc.html self view). */
export type MyRecordSection = "overview" | "personal" | "employment";

/**
 * My profile's Overview, Personal and Employment (UX-B-019, UX-B-020, UX-B-021): the hero, then the
 * section. The profile is read once for both. Personal and Employment only re-arrange what the
 * person already sees of their own record; nothing here is a new field.
 */
export function MyProfileView({
  api,
  section,
  name,
  company,
  today,
  canViewDirectory = false,
}: {
  api: ApiClient;
  section: MyRecordSection;
  /** The signed-in person's name and company, from the session. */
  name: string;
  company: string;
  /** The company's business date (YYYY-MM-DD); the browser's date where the page gives none. */
  today?: string;
  /** employees.directory.view: the Overview's Team panel reads the person's department from the directory. */
  canViewDirectory?: boolean;
}) {
  const [state, reload] = useLoad(() => getMyProfile(api), [api]);
  // The profile a contact edit answered with, with its new version, until the page reloads.
  const [saved, setSaved] = useState<{ data: MyProfile; etag?: string } | null>(null);
  const current = state.kind === "ok" ? (saved ?? { data: state.data, etag: state.etag }) : null;
  const x = current?.data.employee ?? null;
  const day = today ?? todayISO();
  return (
    <>
      <MyHero api={api} current={section} name={name} company={company} profile={current?.data ?? null} loading={state.kind === "loading"} />
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading your profile" />
      ) : !current ? (
        <ErrorState message={failMessage(state as Fail)} onRetry={reload} />
      ) : !x ? (
        <EmptyState title="No employee record">
          Your account ({current.data.user.email}) is not linked to an employee record. HR links it when they invite you from your record.
        </EmptyState>
      ) : (
        <div className="grid min-w-0 gap-5">
          {/* The section's heading, for the outline: the name above is the h1 and the cards below are h3. */}
          <h2 className="sr-only">{sectionLabel(section)}</h2>
          {section === "overview" ? (
            <MyOverviewPanel
              api={api}
              profile={current.data}
              etag={current.etag}
              today={day}
              canViewDirectory={canViewDirectory}
              onSaved={(data, etag) => {
                setSaved({ data, etag });
                toasts.success({ title: "About saved", description: "Your About paragraph is saved and recorded in the audit log." });
              }}
            />
          ) : section === "personal" ? (
            <>
              <ContactCard
                api={api}
                profile={current.data}
                etag={current.etag}
                onSaved={(data, etag) => {
                  setSaved({ data, etag });
                  toasts.success({ title: "Contact details saved", description: "Contact details saved and recorded in the audit log." });
                }}
              />
              {(current.data.hrOwned ?? []).length > 0 && (
                <HrOwnedCard api={api} profile={current.data} onSent={(text) => toasts.success({ title: "Request sent to HR", description: text })} />
              )}
            </>
          ) : (
            <MyEmploymentPanel api={api} profile={current.data} today={day} />
          )}
        </div>
      )}
    </>
  );
}

/** Where the person fills in each thing Profile strength counts (IMP-423). */
const STRENGTH_LINKS: Record<ProfileStrengthItem, string> = {
  personal_email: "/me/profile/personal",
  mobile: "/me/profile/personal",
  current_address: "/me/profile/personal",
  emergency_contact: "/me/profile/personal",
  bank_account: "/me/profile/bank",
  pan: "/me/profile/bank",
  aadhaar_consent: "/me/profile/bank",
  education: "/me/profile/education",
  family: "/me/profile/family",
  document: "/me/profile/documents",
};

/** The answer of a read the person has no right to: nothing is asked of the API. */
function notAsked<T>(): Promise<Result<T>> {
  return Promise.resolve({ kind: "forbidden" });
}

// The Overview's panels (UX-B-019), each from a read the person already makes elsewhere: their
// attendance month (Attendance), leave balances (Leave), skills (the Skills tab) and holidays (the
// dashboard). The Team panel reads the directory, so it is drawn only for someone who may.
function MyOverviewPanel({
  api,
  profile,
  etag,
  today,
  canViewDirectory,
  onSaved,
}: {
  api: ApiClient;
  profile: MyProfile;
  etag?: string;
  today: string;
  canViewDirectory: boolean;
  onSaved: (next: MyProfile, etag?: string) => void;
}) {
  const x = profile.employee!;
  const position = x.position;
  const year = Number(today.slice(0, 4));
  const departmentId = canViewDirectory ? position?.department.id : undefined;
  const [month, reloadMonth] = useLoad(() => myMonth(api, today.slice(0, 7)), [api, today]);
  const [balances, reloadBalances] = useLoad(() => myBalances(api, year), [api, year]);
  const [skills, reloadSkills] = useLoad(() => getSkills(api, { kind: "me" }), [api]);
  const [holidays, reloadHolidays] = useLoad(async (): Promise<Result<Holiday[]>> => {
    const [a, b] = await Promise.all([listMyHolidays(api, year), listMyHolidays(api, year + 1)]);
    if (a.kind !== "ok") return a;
    const list = upcomingHolidays(today, a.data, b.kind === "ok" ? b.data : [], 4);
    // Next year's list failing matters only when this year's has nothing left (as the dashboard, CL-DASH-1 #7).
    if (b.kind !== "ok" && list.length === 0) return b;
    return { kind: "ok", data: list };
  }, [api, today, year]);
  const [team, reloadTeam] = useLoad<EmployeePage>(() => (departmentId ? listEmployees(api, { departmentId }) : notAsked<EmployeePage>()), [api, departmentId]);
  // D-80 (1): Profile strength, the company's items each done or not.
  const [status, reloadStatus] = useLoad(() => getMyProfileStatus(api), [api]);
  // Coming up: the person's own requests, newest start first, so the first page holds the coming ones.
  const [leave, reloadLeave] = useLoad(async (): Promise<Result<LeaveRequest[]>> => {
    const r = await myRequests(api);
    return r.kind === "ok" ? { kind: "ok", data: [...r.data.data] } : r;
  }, [api]);
  return (
    <ProfileOverview
      person={{
        id: x.id,
        joiningDate: profile.joiningDate ?? joinedOn(x),
        department: position?.department.name,
        branch: position?.branch.name,
        manager: position?.reportingManager,
        designation: position?.designation.name,
        grade: position?.grade,
      }}
      today={today}
      year={year}
      reads={{
        month: { state: month, retry: reloadMonth },
        balances: { state: balances, retry: reloadBalances },
        skills: { state: skills, retry: reloadSkills },
        holidays: { state: holidays, retry: reloadHolidays },
        leave: { state: leave, retry: reloadLeave },
        team: departmentId ? { state: team, retry: reloadTeam } : undefined,
        status: { state: status, retry: reloadStatus },
      }}
      strengthLinks={STRENGTH_LINKS}
      aboutText={<AboutEditor api={api} about={profile.about ?? null} etag={etag} onSaved={onSaved} />}
      monthAction={
        <Link href="/attendance" className={panelActionClass}>
          Attendance
        </Link>
      }
      skillsAction={
        <Link href="/me/profile/skills" className={panelActionClass}>
          View all
        </Link>
      }
      leaveAction={
        <Link href="/leave?apply=1" className={panelActionClass}>
          Apply
        </Link>
      }
      teamLink={(count) => (
        <Link href="/hr/employees" className="text-ac-link hover:underline">
          {count != null ? `See all ${count} in the directory` : "See everyone in the directory"}
        </Link>
      )}
    />
  );
}

const ABOUT_MAX = 500;

// The About paragraph (Profile.dc.html L1120; UX-B-019, 00274): the person's own, plain text, at
// most 500 characters, saved against the profile's version. Empty clears it.
function AboutEditor({ api, about, etag, onSaved }: { api: ApiClient; about: string | null; etag?: string; onSaved: (next: MyProfile, etag?: string) => void }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const frame = "border-b border-ac-border px-[18px] pt-4 pb-3.5";
  if (draft === null)
    return (
      <div className={cn(frame, "flex min-w-0 items-start gap-3")}>
        <p className={cn("min-w-0 flex-1 text-[13.5px] leading-[1.55] whitespace-pre-line [overflow-wrap:anywhere]", about ? "text-ac-fg" : "text-ac-muted")}>
          {about ?? "Add a few lines about your work for your colleagues."}
        </p>
        <button type="button" className={cn(buttonClass, "h-7 shrink-0 px-2.5 text-[12px]")} onClick={() => setDraft(about ?? "")}>
          {about ? "Edit about" : "Add about"}
        </button>
      </div>
    );
  async function save() {
    if (draft === null) return;
    setProblem(null);
    if (/[<>]/.test(draft)) return setProblem("Write plain text, without < or >.");
    if (!etag) return setProblem("Your profile can't be edited right now. Refresh the page.");
    setBusy(true);
    const r = await updateMyAbout(api, etag, draft.trim());
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setDraft(null);
      return onSaved(r.data, r.etag);
    }
    if (r.kind === "stale") return setProblem("Your profile changed since you opened it. Refresh the page and edit again.");
    setProblem(failMessage(r));
  }
  return (
    <form
      className={cn(frame, "grid gap-2")}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label htmlFor={id} className="text-[12.5px] font-semibold text-ac-fg">
        About you
      </label>
      <textarea
        id={id}
        value={draft}
        maxLength={ABOUT_MAX}
        rows={3}
        aria-describedby={`${id}-count`}
        onChange={(e) => setDraft(e.target.value)}
        className="min-h-20 w-full resize-y rounded-lg border border-ac-input bg-ac-card px-3 py-2 text-[13.5px] leading-[1.55] text-ac-fg outline-none focus-visible:border-ac-ring focus-visible:ring-[3px] focus-visible:ring-ac-ring/30"
      />
      <p id={`${id}-count`} className="num text-[12px] text-ac-muted">{`${draft.length} of ${ABOUT_MAX}`}</p>
      {problem && (
        <p role="alert" className="rounded-lg bg-ac-error-soft px-3 py-2 text-[13px] text-ac-error">
          {problem}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className={primaryClass} disabled={busy}>
          <Busy busy={busy} label="Saving">
            Save
          </Busy>
        </button>
        <button type="button" className={buttonClass} disabled={busy} onClick={() => (setDraft(null), setProblem(null))}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// The Employment view (Profile.dc.html L2614-2615, self view; UX-B-021): the role and the work
// location, read-only. A change goes through "Request a change" in the hero.
function MyEmploymentPanel({ api, profile, today }: { api: ApiClient; profile: MyProfile; today: string }) {
  const p = profile.employee?.position;
  // Today's shift (IMP-147), from the person's own attendance month; "—" when out of reach.
  const [month] = useLoad(() => myMonth(api, today.slice(0, 7)), [api, today]);
  const shift = month.kind === "loading" ? <Skeleton className="my-0.5 h-4 w-28 rounded" /> : month.kind === "ok" ? (shiftToday(month.data, today) ?? "—") : "—";
  return (
    <div className="grid min-w-0 gap-5 xl:grid-cols-[3fr_2fr]">
      <KeyValues
        id="my-role-h"
        title="Role"
        items={[
          ["Designation", p?.designation.name ?? "—"],
          ["Department", p?.department.name ?? "—"],
          ["Reporting manager", p?.reportingManager?.displayName ?? "—"],
        ]}
      />
      <KeyValues
        id="my-place-h"
        title="Work location"
        items={[
          ["Branch", p?.branch.name ?? "—"],
          ["Shift", shift],
        ]}
      />
    </div>
  );
}

/** Bank & IDs: the accounts, then the identity cards two by two (IMP-425), then the change requests. */
export function MyBankAccounts({ api, aadhaar, travel }: { api: ApiClient; aadhaar?: ReactNode; travel?: ReactNode }) {
  const [state, reload] = useLoad(() => listMyBankAccounts(api), [api]);
  const [requests, reloadRequests] = useLoad(
    () => listMyChangeRequests(api),
    [api],
  );
  const [open, setOpen] = useState<"bank" | "pan" | null>(null);
  const pending =
    requests.kind === "ok"
      ? requests.data.filter((r) => r.status === "pending")
      : [];
  const bankPending = pending.some((r) => r.changeType === "bank_account");
  const panPending = pending.some((r) => r.changeType === "pan");
  const done = (title: string, text: string, ok = true) => {
    setOpen(null);
    if (ok) toasts.success({ title, description: text });
    else toasts.error({ title, description: text });
    reloadRequests();
    reload();
  };
  const start = (which: "bank" | "pan") => {
    setOpen(which);
  };
  return (
    <div className="grid min-w-0 gap-5">
      {pending.length > 0 && (
        <PendingRequests api={api} requests={pending} onCancelled={(text, ok) => done(ok ? "Request cancelled" : "Couldn't cancel the request", text, ok)} />
      )}
      <section aria-labelledby="my-bank-h" className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ac-border px-5 py-4">
          <div className="grid min-w-0 flex-1 basis-[220px] gap-0.5">
            <h2 id="my-bank-h" className="text-[15px] font-semibold text-ac-fg">
              Bank accounts
            </h2>
            <p className="text-[13px] text-ac-muted">
              Shown masked: only the last 4 digits. A new account is used once
              an approver checks it.
            </p>
          </div>
          <button
            type="button"
            className={buttonClass}
            disabled={bankPending}
            onClick={() => start("bank")}
          >
            Change bank account
          </button>
        </div>
        {state.kind === "loading" ? (
          <div className="p-5">
            <LoadingRows rows={2} label="Loading your bank accounts" />
          </div>
        ) : state.kind !== "ok" ? (
          <div className="p-5">
            <ErrorState message={failMessage(state)} onRetry={reload} />
          </div>
        ) : state.data.length === 0 ? (
          <div className="p-5">
            <EmptyState title="No bank account on record">
              Add one with Change bank account. It is used once an approver
              checks it.
            </EmptyState>
          </div>
        ) : (
          <ScrollRegion label="My bank accounts, scrollable">
            <table
              aria-label="My bank accounts"
              className="w-full min-w-[520px] border-collapse text-[13px]"
            >
              <thead className="bg-ac-surface-2">
                <tr>
                  {["Account", "Holder", "IFSC", "Status"].map((h) => (
                    <th key={h} scope="col" className={thClass}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-ac-border">
                {state.data.map((a) => (
                  <tr key={a.id}>
                    <td
                      className={cn(
                        tdClass,
                        "font-mono whitespace-nowrap text-ac-fg",
                      )}
                    >
                      <span className="sr-only">Account ending </span>
                      <span aria-hidden="true">•••• </span>
                      {a.accountNumberLast4}
                    </td>
                    <td className={cn(tdClass, "break-words text-ac-fg")}>
                      {a.accountHolderName}
                    </td>
                    <td className={cn(tdClass, "font-mono text-ac-fg")}>
                      {a.ifsc}
                    </td>
                    <td className={tdClass}>
                      <BankStatus account={a} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </section>
      <div className={cn("grid min-w-0 gap-5", aadhaar && "xl:grid-cols-2")}>
        <section aria-labelledby="my-pan-h" className={cn(cardClass, "min-w-0")}>
          <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
            <div className="grid min-w-0 flex-1 basis-[220px] gap-0.5">
              <h2 id="my-pan-h" className="text-[15px] font-semibold text-ac-fg">
                PAN
              </h2>
              <p className="text-[13px] text-ac-muted">
                If the PAN on your record is wrong, request a correction. An
                approver checks it before it is saved.
              </p>
            </div>
            <button
              type="button"
              className={buttonClass}
              disabled={panPending}
              onClick={() => start("pan")}
            >
              Request a correction
            </button>
          </div>
        </section>
        {aadhaar}
      </div>
      {travel}
      <RequestHistory state={requests} retry={reloadRequests} />
      {open === "bank" && (
        <BankChangeDrawer
          api={api}
          onClose={() => setOpen(null)}
          onDone={(text) => done("Bank change submitted", text)}
        />
      )}
      {open === "pan" && (
        <PanChangeDialog
          api={api}
          onClose={() => setOpen(null)}
          onDone={(text) => done("PAN correction submitted", text)}
        />
      )}
    </div>
  );
}

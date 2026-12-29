"use client";
// The My profile hero (Profile.dc.html L1076-1113, self view; UX-B-020, UX-B-021, UX-B-022): the one
// card that names the person on every My profile page. The name is the page's h1 ("My profile"
// stays the top bar's title), the key facts sit under it, "Request a change" is on the band, and
// the section tabs run along the card's bottom edge: Overview, Personal, Employment, Skills, Bank
// & IDs, Family (Z-22c), Education (HR-016), Documents, Separation (IMP-126), then the app's own
// Notifications (IMP-136) and Security. `min-w-0` keeps the tab row from widening the page on a
// phone: it scrolls sideways instead.
//
// It shows only what the person already sees of their own record: nothing here is a new field.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CalendarDays, IdCard, Mail, Pencil, Phone, UserRound } from "lucide-react";
import { createApiClient, type ApiClient } from "@acube/api-client";
import { tabClass, tabStripClass } from "@/components/app/kit";
import { toasts } from "@/components/app/toast";
import { useLoad } from "@/components/app/use-load";
import { cn } from "@/lib/utils";
import { CLEARED_WORDS, getMyProfile, getMyProfileStatus, type MyProfile, type ProfileStatus } from "./employees-client";
import type { Result } from "@/lib/api-result";
import { EmployeeStatusPill, formatDate } from "./employees";
import { AskHrDialog } from "./profile-changes";
import { CopyButton, ProfileHero, heroPrimaryClass, type HeroFact } from "./profile-hero";
import { joinedOn } from "./profile-logic";

const SECTIONS = [
  // Eleven sections: without icons they all fit a desktop's card (IMP-423).
  // The design's self-view order (Profile.dc.html L2598-2601), then the app's own Notifications and
  // Security last (UX-B-021).
  { id: "overview", label: "Overview", href: "/me/profile" },
  { id: "personal", label: "Personal", href: "/me/profile/personal" },
  { id: "employment", label: "Employment", href: "/me/profile/employment" },
  { id: "skills", label: "Skills", href: "/me/profile/skills" },
  { id: "bank", label: "Bank & IDs", href: "/me/profile/bank" },
  { id: "family", label: "Family", href: "/me/profile/family" },
  { id: "education", label: "Education", href: "/me/profile/education" },
  { id: "documents", label: "Documents", href: "/me/profile/documents" },
  { id: "separation", label: "Separation", href: "/me/profile/separation" },
  { id: "notifications", label: "Notifications", href: "/me/profile/notifications" },
  { id: "security", label: "Security", href: "/me/profile/security" },
] as const;

export type MySection = (typeof SECTIONS)[number]["id"];

/** A section's name, for the heading of its content. */
export const sectionLabel = (id: MySection): string => SECTIONS.find((s) => s.id === id)?.label ?? "";

/**
 * "Request a change" (Profile.dc.html L2606): asks HR to change something HR holds, through the
 * request the Held by HR card already sends (a change request with the new value, or a help desk
 * ticket naming the field). Drawn only when HR holds something for the person.
 */
export function RequestChange({ api, profile, className }: { api: ApiClient; profile: MyProfile; className: string }) {
  const [asking, setAsking] = useState(false);
  const owned = profile.hrOwned ?? [];
  if (!profile.employee || owned.length === 0) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setAsking(true)}>
        <Pencil aria-hidden="true" className="size-4" />
        Request a change
      </button>
      {asking && (
        <AskHrDialog
          api={api}
          fields={owned}
          onClose={() => setAsking(false)}
          onSent={(text) => {
            setAsking(false);
            toasts.success({ title: "Request sent to HR", description: text });
          }}
        />
      )}
    </>
  );
}

/** The hero for a profile already read (or not yet, or not readable: `profile` is then null). */
export function MyHero({
  api,
  current,
  name,
  company,
  profile,
  loading = false,
}: {
  api: ApiClient;
  current: MySection;
  /** The signed-in person's name from the session: the h1 until, and unless, the record names them. */
  name: string;
  company: string;
  profile: MyProfile | null;
  loading?: boolean;
}) {
  const x = profile?.employee ?? null;
  const position = x?.position;
  const manager = position?.reportingManager;
  const joined = joinedOn(x);
  // UX-B-016 (D-80 (2), (3)): the person is online on their own profile; Verified by HR, or what cleared it.
  const hasRecord = !!x;
  const [statusLoad] = useLoad<ProfileStatus>(() => (hasRecord ? getMyProfileStatus(api) : Promise.resolve<Result<ProfileStatus>>({ kind: "forbidden" })), [api, hasRecord]);
  const status = statusLoad.kind === "ok" ? statusLoad.data : null;
  // On a phone the strip scrolls sideways: bring the current section's tab into it.
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = strip.current;
    const on = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && on) nav.scrollLeft += on.getBoundingClientRect().left - nav.getBoundingClientRect().left - 24;
  }, [current]);
  const facts: HeroFact[] = x
    ? [
        { icon: Mail, label: "Work email", plain: true, value: x.workEmail ?? "—" },
        { icon: Phone, label: "Mobile", plain: true, value: profile?.contact?.mobilePhone ?? (profile?.editable?.includes("mobilePhone") ? <Link href="/me/profile/personal" className="text-ac-link hover:underline">Add a mobile number</Link> : "—") },
        // Not a link: the person may not open someone else's record.
        manager ? { icon: UserRound, label: "Reports to", person: manager.displayName, value: manager.displayName } : { icon: UserRound, label: "Reports to", value: "—" },
        { icon: IdCard, label: "Employee ID", value: <span className="font-mono">{x.employeeCode}</span>, after: <CopyButton value={x.employeeCode} label="Copy employee ID" /> },
        // The API gives the joining date only to those who may read the record.
        ...(joined ? [{ icon: CalendarDays, label: "Joined", value: formatDate(joined) }] : []),
      ]
    : [];
  return (
    <ProfileHero
      headingId="me-h"
      name={x?.displayName ?? name}
      pill={x ? <EmployeeStatusPill status={x.status} /> : undefined}
      title={position?.designation.name}
      sub={x ? (position ? `${position.department.name} · ${position.branch.name}` : "No position in effect today") : undefined}
      note={company}
      online={status?.online}
      verified={status?.verified}
      notice={status?.cleared && !status.verified ? `Verification cleared on ${formatDate(status.cleared.at.slice(0, 10))}: ${CLEARED_WORDS[status.cleared.reason]}.` : undefined}
      busy={loading ? "Loading your details" : undefined}
      actions={profile && x && (profile.hrOwned ?? []).length > 0 ? <RequestChange api={api} profile={profile} className={heroPrimaryClass} /> : undefined}
      facts={facts}
      tabs={
        <nav ref={strip} aria-label="Profile sections" className={cn(tabStripClass, "mx-0 border-b-0 px-0")}>
          {SECTIONS.map((s) => (
            <a key={s.id} href={s.href} aria-current={s.id === current ? "page" : undefined} className={tabClass(s.id === current)}>
              {s.label}
            </a>
          ))}
        </nav>
      }
    />
  );
}

/** The hero on a section page that does not read the profile itself: it reads it here. When the
 * read fails the name and the tabs stay, and nothing else is guessed. */
export function MyProfileHero({ api, current, name, company }: { api: ApiClient; current: MySection; name: string; company: string }) {
  const [state] = useLoad(() => getMyProfile(api), [api]);
  return <MyHero api={api} current={current} name={name} company={company} profile={state.kind === "ok" ? state.data : null} loading={state.kind === "loading"} />;
}

export function MyProfileHeader({ current, name, company, csrfToken }: { current: MySection; name: string; company: string; csrfToken: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <MyProfileHero api={api} current={current} name={name} company={company} />;
}

"use client";
// The Users & roles header (Roles.dc.html L1004-1019, L2382; UX-B-033). The page draws the tabs on
// the server; UsersTabs adds the live count to Signed in now once GET /live-sessions says how many
// sessions are live in the viewer's scope (no chip while it loads, at zero, or when it fails: the
// tabs work the same without it). Invite user (primary, mail) picks a person and sends their
// sign-in invitation: the employee record's Send invitation (POST /employees/{id}/invitation), so
// the server's rules, scope and audit are the same.
import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { FormDialog, primaryClass, TabLinks, type TabLink } from "@/components/app/kit";
import { toasts } from "@/components/app/toast";
import { goToSignIn } from "@/components/app/use-load";
import { formatDate } from "@/features/employees/employees";
import { listLiveSessions } from "./access-client";
import { invitationProblem, inviteEmployee } from "@/features/employees/employees-client";
import { PersonPicker } from "@/features/employees/person-picker";

export function UsersTabs({ api, current, tabs, countSessions }: { api: ApiClient; current: string; tabs: TabLink[]; countSessions: boolean }) {
  const [live, setLive] = useState<number | null>(null);
  useEffect(() => {
    if (!countSessions) return;
    let on = true;
    void listLiveSessions(api).then((r) => {
      if (on && r.kind === "ok" && r.data.total) setLive(r.data.total);
    });
    return () => {
      on = false;
    };
  }, [api, countSessions]);
  return <TabLinks label="Users and roles sections" current={current} tabs={tabs.map((t) => (t.id === "sessions" && live ? { ...t, count: live } : t))} />;
}

export function InviteUserButton({ api }: { api: ApiClient }) {
  const [open, setOpen] = useState(false);
  const [person, setPerson] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close(o: boolean) {
    setOpen(o);
    if (!o) {
      setPerson("");
      setError(undefined);
      setProblem(null);
    }
  }

  async function send() {
    if (!person) return setError("Choose the person to invite.");
    setError(undefined);
    setProblem(null);
    setBusy(true);
    const r = await inviteEmployee(api, person);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(invitationProblem(r));
    close(false);
    toasts.success({ title: "Invitation sent", description: `Invitation sent to ${r.data.email}. The link works until ${formatDate(r.data.expiresAt.slice(0, 10))}; sending again replaces it.` });
  }

  return (
    <>
      <button type="button" className={primaryClass} onClick={() => setOpen(true)}>
        <Mail aria-hidden="true" className="size-4" />
        Invite user
      </button>
      {open && (
        <FormDialog
          open
          onOpenChange={close}
          title="Invite a user"
          description="Sends a sign-in invitation to the person's work email. Roles are granted after they join, from People."
          submitLabel="Send invitation"
          busy={busy}
          problem={problem}
          onSubmit={() => void send()}
        >
          <PersonPicker
            api={api}
            label="Person"
            findLabel="Find a person"
            value={person}
            onChange={(id) => setPerson(id)}
            error={error}
            accept={(p) => p.status !== "exited"}
          />
        </FormDialog>
      )}
    </>
  );
}

"use client";
// The joiner's own checklist (HR-006; IMP-122 point 9; Onboarding.dc.html "New joiner's view",
// L1169-1189, L2126-2129): the welcome band and ring, the items in their groups, "Your people" and
// "Day one", from GET /me/onboarding. The joiner ticks and unticks their own items; IT's and HR's
// items and those HR has checked are shown but not theirs to change (the API's canMark, a project
// addition: the design let the joiner tick IT's items too). Ticking says "{title} done" (L2127).
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { toasts } from "@/components/app/toast";
import { changeMyItem, getMine, type Item } from "./onboarding-client";
import { longDay, OWNER_FOR_JOINER, shortDay } from "./onboarding-logic";
import { ChecklistCard, DayOneCard, JoinerLayout, PeopleCard } from "./onboarding-parts";

const SUBTITLE = "Your checklist before your first day, the people who will help you, and your first-day plan.";

export function itemRefusal(f: Fail): string {
  if (f.kind === "conflict" || f.kind === "not_found") return "This item has changed since. Refresh to see it.";
  if (f.kind === "forbidden") return "This item is not yours to tick.";
  return failMessage(f);
}

export function MyOnboarding({ api, organization }: { api: ApiClient; organization: string }) {
  const [state, reload] = useLoad(() => getMine(api), [api]);
  // An item just changed is shown at once; the reload brings the progress.
  const [changed, setChanged] = useState<{ of: unknown; map: Record<string, Item> }>({ of: null, map: {} });
  const local = changed.of === state ? changed.map : {};
  const [busy, setBusy] = useState<string | null>(null);

  // Outcomes are toasts (D-68); an item marked done can be put back from the toast (Undo), the
  // same "undo" the checklist offers.
  async function toggle(it: Item, action: "done" | "undo" = it.state === "pending" ? "done" : "undo") {
    setBusy(it.key);
    const r = await changeMyItem(api, it.key, action);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: `Couldn't change ${it.title}`, description: itemRefusal(r) });
    setChanged((c) => ({ of: state, map: { ...(c.of === state ? c.map : {}), [it.key]: r.data } }));
    if (action === "done") toasts.success({ title: `${it.title} done`, actions: [{ label: "Undo", onClick: () => void toggle(it, "undo") }] });
    reload();
  }

  let body;
  if (state.kind === "loading") body = <LoadingRows rows={4} label="Loading your checklist" />;
  else if (state.kind === "not_found")
    body = <EmptyState title="No onboarding checklist">Your checklist appears here while you are joining. If you expected one, ask HR.</EmptyState>;
  else if (state.kind !== "ok") body = <ErrorState message={`Your checklist could not be loaded. ${failMessage(state)}`} onRetry={reload} />;
  else {
    const m = state.data;
    const items = m.items.map((i) => local[i.key] ?? i);
    const joined = m.stage === "joined";
    body = (
      <JoinerLayout
        checklist={
          <ChecklistCard
            label="Your checklist"
            kicker={`Welcome to ${organization}, ${m.firstName}`}
            title={joined ? `You joined on ${longDay(m.joiningDate)}` : `Get ready for ${longDay(m.joiningDate)}`}
            text={joined ? "Anything still open here, finish with HR." : "Finish these before your first day. HR checks the items that need it."}
            percent={m.progress.percent}
            items={items}
            owners={OWNER_FOR_JOINER}
            busy={busy}
            onToggle={(it) => void toggle(it)}
          />
        }
        side={
          <>
            <PeopleCard people={m.people} />
            <DayOneCard day={shortDay(m.joiningDate)} agenda={m.agenda} />
          </>
        }
      />
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader title="Onboarding" description={SUBTITLE} />
      {body}
    </div>
  );
}

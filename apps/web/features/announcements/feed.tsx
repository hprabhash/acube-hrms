"use client";
// The reader (HR-013; IMP-116 point 9). A project addition: the design has no reader view
// (DESIGN_SPEC_ANNOUNCEMENTS.md, "Detail sheet / reader"), so it uses the HR list's card
// (L1042-1050) without the HR buttons. The feed comes from the API, pinned posts first, then
// newest (IMP-115). A post opens in place; opening an unread one records the read, once, and asks
// the sidebar to count again. A dashboard link names a post with #announcement-{id}, which opens it.
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, PageHeader } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { markRead, myFeed, type FeedPost } from "./announcements-client";
import { audienceWords, publishedWords } from "./announcement-logic";
import { PinnedChip, PostIcon, postCardClass, Problem, UnreadChip } from "./announcement-parts";
import { announceRead } from "./unread";

const SUBTITLE = "Notices from HR for everyone, your branch or your department. Pinned posts come first.";

/** The post a link names (#announcement-{id}), if any. */
const linked = () => (typeof window === "undefined" ? null : (/^#announcement-(.+)$/.exec(window.location.hash)?.[1] ?? null));

export function AnnouncementFeed({ api, timeZone, now }: { api: ApiClient; timeZone: string; /** Fixed in tests. */ now?: Date }) {
  const [state, reload] = useLoad(() => myFeed(api), [api]);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => {
    const id = linked();
    return new Set(id ? [id] : []);
  });
  const [readNow, setReadNow] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const pending = useRef(new Set<string>());
  // The post a link asks for. Read again once the feed is in, because a client navigation
  // updates the URL after the page first renders, and whenever a link changes the hash.
  const [target, setTarget] = useState<string | null>(linked);
  useEffect(() => {
    const follow = () => setTarget(linked());
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  async function record(p: FeedPost) {
    if (p.read || pending.current.has(p.id)) return;
    pending.current.add(p.id);
    setProblem(null);
    const r = await markRead(api, p.id);
    if (r.kind === "ok") {
      setReadNow((s) => new Set(s).add(p.id));
      announceRead();
      return; // stays pending: it is read
    }
    pending.current.delete(p.id);
    if (r.kind === "signed_out") return goToSignIn();
    setProblem(`This announcement could not be marked as read. ${failMessage(r)}`);
  }

  // A linked post opens once the feed is in, and when a link names one. Which post that is, is
  // decided while rendering (the feed this was last done for is kept, and the link is used up), so
  // the post is open in the same paint; the effect below then scrolls to it and records the read.
  const [followed, setFollowed] = useState<{ feed: unknown; post: FeedPost | null }>({ feed: null, post: null });
  if (state.kind === "ok" && (followed.feed !== state || target !== null)) {
    const id = target ?? linked();
    const post = (id ? state.data.data.find((x) => x.id === id) : undefined) ?? null;
    setFollowed({ feed: state, post });
    if (target !== null) setTarget(null);
    if (post) setOpen((s) => (s.has(post.id) ? s : new Set(s).add(post.id)));
  }
  useEffect(() => {
    const p = followed.post;
    if (!p) return;
    document.getElementById(`announcement-${p.id}`)?.scrollIntoView?.({ block: "start" });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- record() hides an earlier failure only when it really sends a read, which it knows from a ref (the reads already sent) that cannot be read while rendering
    void record(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each link followed: when the feed arrives or a link names a post
  }, [followed]);

  function toggle(p: FeedPost) {
    const opening = !open.has(p.id);
    setOpen((s) => {
      const n = new Set(s);
      if (opening) n.add(p.id);
      else n.delete(p.id);
      return n;
    });
    if (opening) void record(p);
  }

  const posts = state.kind === "ok" ? state.data.data.map((p) => (readNow.has(p.id) ? { ...p, read: true } : p)) : [];
  const unread = posts.filter((p) => !p.read).length;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader title="Announcements" description={SUBTITLE} actions={posts.length > 0 && <p className="text-[13px] text-ac-muted">{unread > 0 ? `${unread} unread` : "All read"}</p>} />
      {problem && <Problem>{problem}</Problem>}
      {state.kind === "loading" ? (
        <LoadingRows rows={3} label="Loading announcements" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={`Your announcements could not be loaded. ${failMessage(state)}`} onRetry={reload} />
      ) : posts.length === 0 ? (
        <EmptyState title="No announcements yet">When HR posts a notice for you, it appears here and on your dashboard.</EmptyState>
      ) : (
        <div className="flex flex-col gap-3">
          {posts.map((p) => (
            <FeedCard key={p.id} post={p} open={open.has(p.id)} onToggle={() => toggle(p)} timeZone={timeZone} now={now} />
          ))}
        </div>
      )}
    </div>
  );
}

function FeedCard({ post: p, open, onToggle, timeZone, now }: { post: FeedPost; open: boolean; onToggle: () => void; timeZone: string; now?: Date }) {
  const id = useId();
  return (
    <article id={`announcement-${p.id}`} aria-labelledby={`${id}-t`} className={cn(postCardClass, "scroll-mt-20")}>
      <PostIcon icon={p.icon} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={`${id}-t`} className="min-w-0 text-[14px] text-ac-fg">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={`${id}-b`}
              onClick={onToggle}
              className={cn(
                "inline-flex items-start gap-1.5 rounded-sm text-left break-words outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                p.read ? "font-semibold" : "font-bold",
              )}
            >
              {p.title}
              <ChevronDown aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0 text-ac-muted transition-transform motion-reduce:transition-none", open && "rotate-180")} />
            </button>
          </h2>
          {p.pinned && <PinnedChip />}
          {!p.read && <UnreadChip />}
        </div>
        <p id={`${id}-b`} className={cn("text-[13px] leading-[1.55] break-words whitespace-pre-line text-ac-fg-2", !open && "line-clamp-2")}>
          {p.body}
        </p>
        <div className="flex flex-wrap gap-x-3.5 gap-y-1.5 text-[12px] text-ac-muted">
          <span>{audienceWords(p.audience)}</span>
          <span>{publishedWords(p.publishedAt, timeZone, now)}</span>
        </div>
      </div>
    </article>
  );
}

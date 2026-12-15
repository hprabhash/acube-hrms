// Whether the signed-in person is joining (IMP-122 point 9): the session has no employee status,
// so the sidebar asks GET /me/onboarding, and shows the joiner's Onboarding only while their
// onboarding is open (not joined; a withdrawn one answers 404). Asked only when enabled.
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { useJoining } from "./joining";

const mine = (stage: string) => routedApi((c) => (c.url === "/me/onboarding" ? [200, { stage }] : [404, { status: 404 }]));

describe("useJoining", () => {
  it("is true while the caller's onboarding is open", async () => {
    for (const stage of ["offer_accepted", "documents", "it_setup"]) {
      const { api } = mine(stage);
      const { result } = renderHook(() => useJoining(api, true));
      await waitFor(() => expect(result.current, stage).toBe(true));
    }
  });

  it("is false once joined, without an onboarding, on a failure, and when not asked", async () => {
    const joined = mine("joined");
    const a = renderHook(() => useJoining(joined.api, true));
    await waitFor(() => expect(joined.calls).toHaveLength(1));
    expect(a.result.current).toBe(false);
    const none = routedApi(() => [404, { status: 404 }]);
    const b = renderHook(() => useJoining(none.api, true));
    await waitFor(() => expect(none.calls).toHaveLength(1));
    expect(b.result.current).toBe(false);
    const off = mine("documents");
    const c = renderHook(() => useJoining(off.api, false));
    expect(c.result.current).toBe(false);
    expect(off.calls).toHaveLength(0);
  });
});

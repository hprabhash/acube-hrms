"use client";
// List suggestions in forms (D-56, 2026-12-24; KL-118). A free-text field offers the company's
// active values of a master list (banks, countries, visa types) as browser suggestions; anything
// else may still be typed. A list the caller can't read, or a failed read, just offers nothing.
import { useEffect, useId, useState, type ComponentProps } from "react";
import type { ApiClient } from "@acube/api-client";
import { TextField } from "@/components/app/kit";
import { call } from "@/lib/api-result";
import type { ListKey, MasterValues } from "./org-client";

export function useListSuggestions(api: ApiClient, listKey: ListKey): string[] {
  const [labels, setLabels] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void call<MasterValues>(() => api.GET("/master-lists/{listKey}/values", { params: { path: { listKey }, query: { status: "active" } } })).then((r) => {
      if (live && r.kind === "ok") setLabels(r.data.data.filter((v) => v.active).map((v) => v.label));
    });
    return () => {
      live = false;
    };
  }, [api, listKey]);
  return labels;
}

/** A TextField whose browser suggestions are a master list's active values. */
export function SuggestField({ api, listKey, ...field }: { api: ApiClient; listKey: ListKey } & ComponentProps<typeof TextField>) {
  const labels = useListSuggestions(api, listKey);
  const id = useId();
  return (
    <>
      <TextField {...field} list={labels.length ? id : undefined} autoComplete="off" />
      {labels.length > 0 && (
        <datalist id={id}>
          {labels.map((l) => (
            <option key={l} value={l} />
          ))}
        </datalist>
      )}
    </>
  );
}

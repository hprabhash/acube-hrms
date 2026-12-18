"use client";
// One way to choose a person from the directory (KL-81). The list is searched on the server, so
// anyone in the caller's scope can be chosen, not only the directory's first page: a search
// field sends the typed text 300 ms after the last key (the API needs at least 2 characters),
// and a select lists up to PERSON_MATCHES matches. The person chosen, and any `keep` options
// (today's value), stay listed after the search moves on.
import { useEffect, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { SelectField, TextField } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { listEmployees, type EmployeeSummary, type EmployeeStatus } from "./employees-client";

export const PERSON_MATCHES = 20;
export const personLabel = (p: { displayName: string; employeeCode: string }) => `${p.displayName} · ${p.employeeCode}`;

type Option = { value: string; label: string };

export function PersonPicker({
  api,
  label,
  findLabel,
  value,
  onChange,
  error,
  emptyLabel = "Choose a person",
  status,
  accept,
  keep = [],
  required,
}: {
  api: ApiClient;
  /** The select's label, e.g. "Reports to (optional)". */
  label: string;
  /** The search field's label, e.g. "Find a manager". */
  findLabel: string;
  value: string;
  onChange: (id: string) => void;
  error?: string;
  /** The first option, for no one chosen. */
  emptyLabel?: string;
  /** Only people with this employment status. */
  status?: EmployeeStatus;
  /** Only the matches this accepts, e.g. people who have joined and not left. */
  accept?: (p: EmployeeSummary) => boolean;
  /** Options to keep listed whatever the search shows, e.g. today's value. */
  keep?: Option[];
  required?: boolean;
}) {
  const [find, setFind] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQ(find.trim().length >= 2 ? find.trim() : ""), 300);
    return () => clearTimeout(t);
  }, [find]);
  const [people] = useLoad(
    () => listEmployees(api, { limit: PERSON_MATCHES, ...(q ? { q } : {}), ...(status ? { status } : {}) }),
    [api, q, status],
  );
  const [chosen, setChosen] = useState<Option | null>(null);
  const matches = people.kind === "ok" ? people.data.data.filter((p) => !accept || accept(p)) : [];
  const kept = [...keep, ...(chosen ? [chosen] : [])].filter(
    (o, i, all) => o.value && all.findIndex((x) => x.value === o.value) === i && !matches.some((m) => m.id === o.value),
  );
  const failed = people.kind !== "loading" && people.kind !== "ok";

  return (
    <>
      <TextField
        label={findLabel}
        type="search"
        value={find}
        onChange={(e) => setFind(e.target.value)}
        hint={`Type at least 2 letters of a name or employee ID; up to ${PERSON_MATCHES} matches are listed below.`}
        autoComplete="off"
      />
      <SelectField
        label={label}
        value={value}
        onChange={(e) => {
          const id = e.target.value;
          const m = matches.find((x) => x.id === id);
          if (m) setChosen({ value: id, label: personLabel(m) });
          onChange(id);
        }}
        error={error}
        required={required}
        hint={
          people.kind === "forbidden"
            ? "Choosing a person needs access to the employee directory."
            : failed
              ? "The directory could not be loaded."
              : people.kind === "ok" && q && !matches.length
                ? "No one matches that search."
                : undefined
        }
        options={[{ value: "", label: emptyLabel }, ...kept, ...matches.map((m) => ({ value: m.id, label: personLabel(m) }))]}
      />
    </>
  );
}

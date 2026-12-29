"use client";

// The list exports of owner decision D-75 (D-08): the Export a list's header draws, making the
// list into a private CSV file of the person who asked. The button keeps its size while it works
// (aria-busy, no label swap); the toaster says what happened: the rows exported and Download
// again, or why it was refused. Each export needs its own permission, held by no role by default,
// so a page shows the button only to a holder.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Download } from "lucide-react";
import { buttonClass, primaryClass } from "@/components/app/kit";
import { toasts } from "@/components/app/toast";
import { call, failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { downloadLink } from "./documents-client";
import { exportFailure } from "./export-button";
import { isWebUrl } from "./file-parts";

type Made = { fileId: string; rows: number; fileName: string };

/** The list exports: their endpoint and the permission a refusal names. */
export const LIST_EXPORTS = {
  directory: {
    path: "/employees/exports",
    permission: "the directory export permission",
  },
  myAttendance: {
    path: "/me/attendance/exports",
    permission: "the permission to export your attendance",
  },
  myProjectHours: {
    path: "/me/project-hours/exports",
    permission: "the permission to export your project hours",
  },
  taxDeclarations: {
    path: "/payroll/tax-declarations/exports",
    permission: "the declarations export permission for every branch",
  },
  payrollReimbursements: {
    path: "/payroll/reimbursements/exports",
    permission: "the claims export permission for every branch",
  },
  loanSchedule: {
    path: "/payroll/loans/exports",
    permission: "the loan schedule export permission for every branch",
  },
  assetRequests: {
    path: "/asset-requests/exports",
    permission: "the asset requests export permission",
  },
  // D-78 (7): a cycle's ratings (its cycleId in `pathParams`).
  appraisalRatings: {
    path: "/hr/appraisal-cycles/{cycleId}/exports",
    permission: "the ratings export permission",
  },
} as const;

export type ListExportKind = keyof typeof LIST_EXPORTS;

/** Asks the API to make the export (the body is the list's own options, if any). */
export function startListExport(
  api: ApiClient,
  kind: ListExportKind,
  body: Record<string, unknown> = {},
  pathParams?: Record<string, string>,
): Promise<Result<Made>> {
  // Every list export takes a JSON body and answers SavedReportExport; the paths are typed in the
  // generated client, and the union of literal paths is narrowed here once.
  const path = LIST_EXPORTS[kind].path as "/employees/exports";
  return call<Made>(() => api.POST(path, { ...(pathParams ? { params: { path: pathParams } as never } : {}), body: body as never }));
}

/** Opens the export's 5-minute link; false (and an error in toast `id`) when it cannot be opened. */
async function openExport(
  api: ApiClient,
  fileId: string,
  openUrl: (url: string) => void,
  id?: string,
): Promise<boolean> {
  const l = await downloadLink(api, fileId);
  if (l.kind === "ok" && isWebUrl(l.data.url)) {
    openUrl(l.data.url);
    return true;
  }
  toasts.error(
    {
      title: "Couldn't open the export",
      description:
        l.kind === "not_found"
          ? "This export has been deleted. Export again."
          : failMessage(l.kind === "ok" ? { kind: "error" } : l),
    },
    id,
  );
  return false;
}

export function ListExportButton({
  api,
  kind,
  body,
  pathParams,
  label = "Export",
  primary = false,
  ghost = false,
  openUrl = (url) => window.location.assign(url),
}: {
  api: ApiClient;
  kind: ListExportKind;
  body?: Record<string, unknown>;
  /** The path's parameters, for an export of one record's list (a cycle's ratings). */
  pathParams?: Record<string, string>;
  label?: string;
  primary?: boolean;
  /** A quiet header action (Employees.dc.html: Export is a ghost button). */
  ghost?: boolean;
  openUrl?: (url: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    // One toast from start to finish: loading, then what happened (D-68).
    const id = toasts.loading({
      title: "Exporting…",
      description: "Making the file. It opens when it is ready.",
    });
    try {
      const r = await startListExport(api, kind, body, pathParams);
      if (r.kind !== "ok") {
        toasts.error(
          {
            title: "Couldn't export",
            description: exportFailure(
              r,
              `You need ${LIST_EXPORTS[kind].permission}. Ask an administrator.`,
            ),
          },
          id,
        );
      } else if (await openExport(api, r.data.fileId, openUrl, id)) {
        const fileId = r.data.fileId;
        toasts.success(
          {
            title: `Exported ${r.data.rows} ${r.data.rows === 1 ? "row" : "rows"}`,
            description:
              "Only you can download it; it is deleted after 24 hours.",
            actions: [
              {
                label: "Download again",
                onClick: () => void openExport(api, fileId, openUrl),
              },
            ],
          },
          id,
        );
      }
    } catch {
      // A thrown error never shows its message (it can carry server details).
      toasts.error(
        {
          title: "That didn't work",
          description: "Check your connection and try again.",
        },
        id,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      className={cn(
        primary ? primaryClass : buttonClass,
        ghost && !primary && "border-transparent bg-transparent",
      )}
      aria-busy={busy || undefined}
      disabled={busy}
      onClick={run}
    >
      <Download aria-hidden="true" className="size-4" />
      {label}
    </button>
  );
}

"use client";
// Opens an uploaded policy PDF through its short-lived link (only an http(s) one), for the reader,
// the handbook reader and HR's view.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { goToSignIn } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { downloadLink } from "@/features/files/documents-client";
import { isWebUrl } from "@/features/files/file-parts";

export function useOpenPdf(api: ApiClient, openUrl: (url: string) => void) {
  const [opening, setOpening] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  async function open(fileId: string) {
    setProblem(null);
    setOpening(fileId);
    const r = await downloadLink(api, fileId);
    setOpening(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok" && isWebUrl(r.data.url)) return openUrl(r.data.url);
    setProblem(r.kind === "ok" ? "The download link could not be opened." : failMessage(r));
  }
  return { opening, problem, open };
}

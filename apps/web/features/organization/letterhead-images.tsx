"use client";
// The company logo and the authorised signatory's signature (Z-27e; owner decision D-14 (4)), under the
// legal details on Admin › Settings › Organisation. Letters and settlement statements print the logo
// at the top and the signature above the signatory's name. The org admin uploads a PNG or JPG of up to
// 1 MB (scanned like every upload), which is saved at once as a new version of the legal details,
// through its own endpoint, so unsaved edits in the form above are neither sent nor lost.
import { useEffect, useId, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { CircleAlert, ImageUp, Trash2 } from "lucide-react";
import { Busy, buttonClass } from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { downloadLink } from "@/features/files/documents-client";
import { isWebUrl } from "@/features/files/file-parts";
import { IMAGE_ACCEPT, uploadFile } from "@/features/files/upload";
import { saveLetterhead, type LegalDetails } from "./legal-details-client";

type Slot = "logoFileId" | "signatureFileId";
const SLOTS: { key: Slot; title: string; noun: string; alt: string; none: string; hint: string }[] = [
  {
    key: "logoFileId",
    title: "Company logo",
    noun: "logo",
    alt: "The company logo",
    none: "No logo yet. Letters print the company name alone.",
    hint: "Printed at the top of letters and settlement statements.",
  },
  {
    key: "signatureFileId",
    title: "Signatory's signature",
    noun: "signature",
    alt: "The signatory's signature",
    none: "No signature yet. Letters leave a space to sign.",
    hint: "Printed above the authorised signatory's name on letters. Use a clear image on a white or transparent background.",
  },
];

function Preview({ api, fileId, alt, noun }: { api: ApiClient; fileId: string; alt: string; noun: string }) {
  const [url, setUrl] = useState<string | null | "failed">(null);
  useEffect(() => {
    let live = true;
    void downloadLink(api, fileId).then((r) => {
      if (live) setUrl(r.kind === "ok" && isWebUrl(r.data.url) ? r.data.url : "failed");
    });
    return () => {
      live = false;
    };
  }, [api, fileId]);
  if (url === "failed") return <p className="text-[12px] text-ac-muted">The {noun} cannot be shown just now.</p>;
  if (!url) return <p className="text-[12px] text-ac-muted">Loading the {noun}…</p>;
  // A signed storage link, not an optimisable asset.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} className="max-h-16 max-w-48 rounded border border-ac-border bg-white object-contain p-1" />;
}

export function LetterheadImages({
  api,
  details,
  etag,
  editable,
  onSaved,
  putFetch,
}: {
  api: ApiClient;
  details: LegalDetails;
  etag: string;
  editable: boolean;
  onSaved: () => void;
  putFetch?: typeof fetch;
}) {
  const ids = useId();
  const [busy, setBusy] = useState<Slot | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function save(slot: (typeof SLOTS)[number], fileId: string | null) {
    const r = await saveLetterhead(api, { logoFileId: details.logoFileId, signatureFileId: details.signatureFileId, [slot.key]: fileId }, etag);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setMessage(
        fileId
          ? `The ${slot.noun} is saved as version ${r.data.detailsVersion}. Letters issued from now print it.`
          : `The ${slot.noun} is removed as version ${r.data.detailsVersion}.`,
      );
      return onSaved();
    }
    setProblem(r.kind === "conflict" && r.code === "setting_locked" ? "An org admin has locked the legal details." : failMessage(r));
    if (r.kind === "stale") onSaved();
  }

  async function upload(slot: (typeof SLOTS)[number], file: File) {
    setMessage(null);
    setProblem(null);
    setBusy(slot.key);
    const up = await uploadFile(api, file, { purpose: "letterhead_image", fetch: putFetch });
    if (up.kind === "signed_out") return goToSignIn();
    if (up.kind === "failed") {
      setBusy(null);
      return setProblem(up.message);
    }
    await save(slot, up.file.id);
    setBusy(null);
  }

  async function remove(slot: (typeof SLOTS)[number]) {
    setMessage(null);
    setProblem(null);
    setBusy(slot.key);
    await save(slot, null);
    setBusy(null);
  }

  return (
    <fieldset className="grid min-w-0 gap-3">
      <legend className="mb-2 grid gap-0.5">
        <span className="text-[13px] font-semibold text-ac-fg">Letterhead</span>
        <span className="text-[12px] text-ac-muted">Images printed on letters; PNG or JPG, up to 1 MB each</span>
      </legend>
      {message && (
        <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {problem && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
          {problem}
        </p>
      )}
      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        {SLOTS.map((slot) => {
          const current = details[slot.key];
          const inputId = `${ids}-${slot.key}`;
          return (
            <div key={slot.key} className="grid min-w-0 content-start gap-2">
              <span className="text-[13px] text-ac-fg">{slot.title}</span>
              {current ? <Preview api={api} fileId={current} alt={slot.alt} noun={slot.noun} /> : <p className="text-[12px] text-ac-muted">{slot.none}</p>}
              <p className="text-[12px] text-ac-muted">{slot.hint}</p>
              {editable && (
                <div className="flex flex-wrap gap-2">
                  <input
                    id={inputId}
                    type="file"
                    accept={IMAGE_ACCEPT}
                    className="sr-only"
                    aria-label={`Upload a ${slot.noun}`}
                    disabled={busy !== null}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void upload(slot, file);
                    }}
                  />
                  <label htmlFor={inputId} aria-hidden="true" className={cn(buttonClass, "cursor-pointer", busy !== null && "pointer-events-none opacity-60")}>
                    <Busy busy={busy === slot.key} label="Saving…">
                      <ImageUp aria-hidden="true" className="size-4" />
                      {current ? `Replace the ${slot.noun}` : `Upload a ${slot.noun}`}
                    </Busy>
                  </label>
                  {current && (
                    <button type="button" className={buttonClass} disabled={busy !== null} onClick={() => void remove(slot)}>
                      <Trash2 aria-hidden="true" className="size-4" />
                      Remove the {slot.noun}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

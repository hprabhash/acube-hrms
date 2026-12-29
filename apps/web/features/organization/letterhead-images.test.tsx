// The company logo and the signatory's signature on letters (Z-27e; owner decision D-14 (4)): the org
// admin uploads a PNG or JPG of up to 1 MB, which is scanned and then saved on the legal details with
// If-Match; the current image is previewed; it can be removed; viewers see it without the controls.
// Fictional values only.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { checkFile } from "@/features/files/upload";
import { LetterheadImages } from "./letterhead-images";

const details = (over: Record<string, unknown> = {}) => ({
  legalName: "Fictional Example Technologies Private Limited",
  registeredAddress: null,
  pan: "AAACF1234E",
  tan: null,
  gstin: null,
  epfEstablishmentCode: null,
  esiEmployerCode: null,
  ptRegistration: null,
  lwfRegistration: null,
  shopsActRegistration: null,
  signatoryName: "Asha Rao",
  signatoryDesignation: "Director",
  logoFileId: null,
  signatureFileId: null,
  detailsVersion: 3,
  source: "Company setting",
  effectiveFrom: "2026-12-01",
  canChange: true,
  version: '"3"',
  branchRegistrations: [],
  formats: { epf: "^[A-Z]{5}[0-9]{10}$", esi: "^[0-9]{17}$", pt: "^[A-Z0-9][A-Z0-9/-]{2,29}$", lwf: "^[A-Z0-9][A-Z0-9/-]{2,29}$", shops: "^[A-Z0-9][A-Z0-9/-]{2,29}$" },
  ...over,
});
const fileInfo = (id: string, name: string, type = "image/png") => ({
  id,
  purpose: "letterhead_image",
  originalName: name,
  contentType: type,
  sizeBytes: 20_000,
  status: "ready" as const,
  createdAt: "2026-12-21T06:00:00Z",
});
const png = (name = "logo.png", size = 20_000) => new File([new Uint8Array(size)], name, { type: "image/png" });

function fake(over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi((c) => {
    const r = over(c);
    if (r) return r;
    if (c.url === "/files/uploads")
      return [201, { file: { ...fileInfo("f7", "logo.png"), status: "pending" }, upload: { method: "PUT", url: "http://web.test/s", headers: {}, expiresAt: "2026-12-21T06:15:00Z" } }];
    if (c.url === "/files/f7/complete") return [200, fileInfo("f7", "logo.png")];
    if (/^\/files\/[^/]+\/download-link$/.test(c.url)) return [200, { url: "http://web.test/img/" + c.url.split("/")[2], expiresAt: "2026-12-21T06:05:00Z" }];
    if (c.url === "/organization/legal-details/letterhead" && c.method === "PUT") return [200, details({ ...(c.body as object), detailsVersion: 4 }), { etag: '"4"' }];
    return [500];
  });
}

describe("letterhead image limits", () => {
  it("takes a PNG or JPG of up to 1 MB, nothing else", () => {
    expect(checkFile(png(), "letterhead_image")).toBeNull();
    expect(checkFile(new File([new Uint8Array(10)], "sign.jpg", { type: "image/jpeg" }), "letterhead_image")).toBeNull();
    expect(checkFile(new File([new Uint8Array(10)], "logo.pdf", { type: "application/pdf" }), "letterhead_image")).toBe("Upload a PNG or JPG, up to 1 MB.");
    expect(checkFile(png("big.png", 1024 * 1024 + 1), "letterhead_image")).toBe("Upload a PNG or JPG, up to 1 MB.");
    // Other purposes keep their limits.
    expect(checkFile(new File([new Uint8Array(10)], "x.pdf", { type: "application/pdf" }))).toBeNull();
  });
});

describe("LetterheadImages", () => {
  it("uploads a logo and saves it on the legal details with If-Match", async () => {
    const stored = vi.fn(async (..._a: unknown[]) => new Response(null, { status: 200 }));
    const onSaved = vi.fn();
    const { api, calls } = fake();
    const user = userEvent.setup();
    const { container } = render(<LetterheadImages api={api} details={details()} etag='"3"' editable onSaved={onSaved} putFetch={stored as unknown as typeof fetch} />);
    expect(screen.getByText("No logo yet. Letters print the company name alone.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.upload(screen.getByLabelText("Upload a logo"), png());
    expect((await screen.findByRole("status", { name: "Company logo saved" })).textContent).toContain("The logo is saved as version 4. Letters issued from now print it.");
    expect(stored).toHaveBeenCalledTimes(1);
    const put = calls.find((c) => c.method === "PUT" && c.url === "/organization/legal-details/letterhead");
    expect(put?.headers.get("If-Match")).toBe('"3"');
    expect(put?.body).toEqual({ logoFileId: "f7", signatureFileId: null });
    expect(calls.find((c) => c.url === "/files/uploads")?.body).toMatchObject({ purpose: "letterhead_image", contentType: "image/png" });
    expect(onSaved).toHaveBeenCalled();
  });

  it("refuses a PDF before uploading anything", async () => {
    const { api, calls } = fake();
    const user = userEvent.setup({ applyAccept: false });
    render(<LetterheadImages api={api} details={details()} etag='"3"' editable onSaved={() => {}} />);
    await user.upload(screen.getByLabelText("Upload a signature"), new File([new Uint8Array(10)], "sign.pdf", { type: "application/pdf" }));
    expect((await screen.findByRole("alert", { name: "Couldn't upload the image" })).textContent).toContain("Upload a PNG or JPG, up to 1 MB.");
    expect(calls).toHaveLength(0);
  });

  it("previews the current signature and removes it", async () => {
    const { api, calls } = fake();
    const user = userEvent.setup();
    render(<LetterheadImages api={api} details={details({ signatureFileId: "s1" })} etag='"3"' editable onSaved={() => {}} />);
    const img = (await screen.findByRole("img", { name: "The signatory's signature" })) as HTMLImageElement;
    expect(img.src).toBe("http://web.test/img/s1");
    await user.click(screen.getByRole("button", { name: "Remove the signature" }));
    expect((await screen.findByRole("status", { name: "Signatory's signature removed" })).textContent).toContain("The signature is removed as version 4.");
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.body).toEqual({ logoFileId: null, signatureFileId: null });
  });

  it("never shows a link that is not http(s)", async () => {
    const { api } = fake((c) => (c.url.endsWith("/download-link") ? [200, { url: "javascript:alert(1)", expiresAt: "2026-12-21T06:05:00Z" }] : undefined));
    render(<LetterheadImages api={api} details={details({ logoFileId: "l1" })} etag='"3"' editable onSaved={() => {}} />);
    expect(await screen.findByText("The logo cannot be shown just now.")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("shows the images without the controls to a viewer", async () => {
    const { api } = fake();
    render(<LetterheadImages api={api} details={details({ logoFileId: "l1", canChange: false })} etag='"3"' editable={false} onSaved={() => {}} />);
    expect(await screen.findByRole("img", { name: "The company logo" })).toBeTruthy();
    expect(screen.queryByLabelText("Upload a logo")).toBeNull();
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(screen.getByText("No signature yet. Letters leave a space to sign.")).toBeTruthy();
  });
});

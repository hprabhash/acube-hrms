// The shared upload pieces (IMP-138, extracted from IMP-120's upload dialog so tax proofs reuse
// them): the drop zone over a hidden file input (Payslips.dc.html .dropz L855-856 and .pf-drop
// L967-970), the selected-file chip (.pf-file L971-974) and the http(s) link check.
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { FileChip, FileDropZone, fileKind, isWebUrl } from "./file-parts";

const pdf = (name = "elss.pdf") => new File(["%PDF"], name, { type: "application/pdf" });

describe("FileDropZone", () => {
  it("hands over every chosen file and names the input by its words", async () => {
    const onFiles = vi.fn();
    const { container } = render(<FileDropZone title="Upload documents" sub="Drag files here or click to choose" hint="PDF, PNG or JPG, up to 10 MB" multiple onFiles={onFiles} />);
    const input = screen.getByLabelText(/Upload documents/);
    expect(input.getAttribute("type")).toBe("file");
    expect(input.hasAttribute("multiple")).toBe(true);
    await userEvent.upload(input, [pdf("a.pdf"), pdf("b.pdf")]);
    expect(onFiles).toHaveBeenCalledTimes(1);
    expect(onFiles.mock.calls[0]![0].map((f: File) => f.name)).toEqual(["a.pdf", "b.pdf"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("takes dropped files, and none while disabled", () => {
    const onFiles = vi.fn();
    const { rerender } = render(<FileDropZone title="Choose a file" hint="PDF" onFiles={onFiles} />);
    const zone = screen.getByText("Choose a file").closest("label")!;
    fireEvent.drop(zone, { dataTransfer: { files: [pdf()] } });
    expect(onFiles).toHaveBeenCalledTimes(1);
    rerender(<FileDropZone title="Choose a file" hint="PDF" onFiles={onFiles} disabled />);
    fireEvent.drop(zone, { dataTransfer: { files: [pdf()] } });
    expect(onFiles).toHaveBeenCalledTimes(1);
  });

  it("marks the input invalid and points it at the error", () => {
    render(
      <>
        <FileDropZone title="Choose a file" hint="PDF" invalid errorId="err" onFiles={() => {}} />
        <p id="err">Choose a file to upload.</p>
      </>,
    );
    const input = screen.getByLabelText(/Choose a file/);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toContain("err");
  });
});

describe("FileChip", () => {
  it("shows the file's kind, name and state, with a named remove button", async () => {
    const onRemove = vi.fn();
    const { container } = render(<FileChip name="LIC premium receipt 2026.pdf" detail="Ready to submit" tone="success" onRemove={onRemove} removeLabel="Remove LIC premium receipt 2026.pdf" />);
    expect(screen.getByText("PDF")).toBeTruthy();
    expect(screen.getByText("LIC premium receipt 2026.pdf")).toBeTruthy();
    expect(screen.getByText("Ready to submit")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Remove LIC premium receipt 2026.pdf" }));
    expect(onRemove).toHaveBeenCalled();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("has no remove button without onRemove", () => {
    render(<FileChip name="rent.png" detail="12 KB" />);
    expect(screen.getByText("PNG")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("fileKind and isWebUrl", () => {
  it("names a file's kind from its extension", () => {
    expect(fileKind("a.PDF")).toBe("PDF");
    expect(fileKind("scan.jpeg")).toBe("JPG");
    expect(fileKind("x.jpg")).toBe("JPG");
    expect(fileKind("noext")).toBe("FILE");
  });
  it("follows only http and https links (Codex, IMP-120)", () => {
    expect(isWebUrl("http://web.test/api/storage/local?k=1")).toBe(true);
    expect(isWebUrl("https://s3.example/x")).toBe(true);
    expect(isWebUrl("javascript:alert(1)")).toBe(false);
    expect(isWebUrl("data:text/html,x")).toBe(false);
  });
});

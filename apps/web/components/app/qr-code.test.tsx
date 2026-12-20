// The QR code picture (Z-13; KL-62): dark modules on a light square with a 4-module quiet
// zone, in both themes, named for screen readers; nothing when the text can't be encoded.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { encodeQr } from "@/lib/qr";
import { QrCode } from "./qr-code";

describe("QrCode", () => {
  it("draws every dark module inside a quiet zone, as a named image", () => {
    const text = "otpauth://totp/ACUBE%20HRMS:asha?secret=JBSWY3DPEHPK3PXP&issuer=ACUBE%20HRMS";
    const { container } = render(<QrCode text={text} label="QR code for your authenticator app" />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe("QR code for your authenticator app");
    const { modules } = encodeQr(text);
    const size = modules.length;
    expect(svg.getAttribute("viewBox")).toBe(`0 0 ${size + 8} ${size + 8}`);
    expect(container.querySelector("rect")!.getAttribute("fill")).toBe("#ffffff");
    const path = container.querySelector("path")!;
    expect(path.getAttribute("fill")).toBe("#000000");
    const cells = (path.getAttribute("d") ?? "").match(/M\d+ \d+h1v1h-1z/g) ?? [];
    expect(cells.length).toBe(modules.flat().filter(Boolean).length);
    expect(cells[0]).toBe("M4 4h1v1h-1z"); // the top-left finder's corner, inside the quiet zone
  });

  it("draws nothing when the text is too long for a QR code", () => {
    const { container } = render(<QrCode text={"x".repeat(300)} label="QR code" />);
    expect(container.innerHTML).toBe("");
  });
});

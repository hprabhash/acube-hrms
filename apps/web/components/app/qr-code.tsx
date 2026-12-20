// A QR code picture (Z-13; KL-62), drawn from lib/qr. Scanners need dark modules on a light
// ground and a 4-module quiet zone, so the colours are fixed in both themes.
import { useMemo } from "react";
import { encodeQr } from "@/lib/qr";

export function QrCode({ text, label, className }: { text: string; label: string; className?: string }) {
  const code = useMemo(() => {
    try {
      return encodeQr(text);
    } catch {
      return null; // too long: the page still shows the key to type in
    }
  }, [text]);
  if (!code) return null;
  const size = code.modules.length + 8;
  let d = "";
  code.modules.forEach((row, y) => row.forEach((dark, x) => dark && (d += `M${x + 4} ${y + 4}h1v1h-1z`)));
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className={className}>
      <rect width={size} height={size} fill="#ffffff" />
      <path d={d} fill="#000000" />
    </svg>
  );
}

// The text an API PDF draws, decoded through the file's own ToUnicode maps (UX-D-011: the API
// draws in embedded Inter as glyph numbers, so the words are not in the file as literal text).
// Reads only what the API's writer produces: uncompressed page content, one "/Fn size Tf x y Td
// <hex> Tj" per run, and Type0 fonts with a bfchar ToUnicode CMap. Runs are joined with newlines.
export function pdfText(body: string): string {
  const maps = new Map<string, Map<string, string>>();
  for (const m of body.matchAll(/\/Font\s*<<([^>]*)>>/g)) {
    for (const [, name, obj] of (m[1] ?? "").matchAll(/\/(F\d+) (\d+) 0 R/g)) {
      const font = new RegExp(`\\n${obj} 0 obj\\n<<[^]*?/ToUnicode (\\d+) 0 R`).exec(body);
      const cmap = font && new RegExp(`\\n${font[1]} 0 obj\\n[^]*?stream\\n([^]*?)endstream`).exec(body);
      const map = new Map<string, string>();
      for (const [, g, u] of (cmap?.[1] ?? "").matchAll(/<([0-9A-F]{4})> <([0-9A-F]+)>/g)) {
        map.set(g ?? "", String.fromCharCode(...(u ?? "").match(/.{4}/g)!.map((h) => parseInt(h, 16))));
      }
      maps.set(name ?? "", map);
    }
  }
  const runs: string[] = [];
  for (const [, font, hex] of body.matchAll(/\/(F\d+) [\d.]+ Tf [-\d.]+ [-\d.]+ Td <([0-9A-F]*)> Tj/g)) {
    const map = maps.get(font ?? "");
    runs.push(((hex ?? "").match(/.{4}/g) ?? []).map((g) => map?.get(g) ?? "?").join(""));
  }
  return runs.join("\n");
}

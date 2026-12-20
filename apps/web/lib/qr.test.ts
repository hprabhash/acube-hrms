// The QR encoder (Z-13; KL-62): byte mode, error correction level M, versions 1 to 10
// (ISO/IEC 18004). No QR library is installed and none may be added without approval, so
// the encoder is ours, checked against values from the standard and read back by an
// independent decoder written here.
import { describe, expect, it } from "vitest";
import { encodeQr, formatBits, reedSolomon, versionBits } from "./qr";

// GF(256) with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1, written separately from the encoder.
const EXP: number[] = [];
const LOG: number[] = new Array(256).fill(0);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
}
const gmul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[(LOG[a]! + LOG[b]!) % 255]!);

describe("Reed-Solomon", () => {
  it("gives the standard's error correction codewords for 1-M HELLO WORLD", () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(reedSolomon(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });
});

describe("format and version information", () => {
  it("matches the standard's level M, mask 0 format string", () => {
    expect(formatBits(0)).toBe(0b101010000010010);
  });
  it("gives a valid BCH(15,5) word, masked, for every mask", () => {
    for (let mask = 0; mask < 8; mask++) {
      let v = formatBits(mask) ^ 0x5412;
      expect(v >> 10).toBe(mask); // level M is 00, so the data bits are the mask
      for (let i = 14; i >= 10; i--) if ((v >> i) & 1) v ^= 0x537 << (i - 10);
      expect(v).toBe(0);
    }
  });
  it("matches the standard's version 7 information", () => {
    expect(versionBits(7)).toBe(0x07c94);
  });
});

describe("version choice", () => {
  // Byte-mode capacities at level M (ISO/IEC 18004 table 7).
  const capacity = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
  it("uses the smallest version that holds the text", () => {
    capacity.forEach((n, i) => {
      expect(encodeQr("a".repeat(n)).version).toBe(i + 1);
      if (i < 9) expect(encodeQr("a".repeat(n + 1)).version).toBe(i + 2);
    });
  });
  it("refuses text longer than version 10 holds", () => {
    expect(() => encodeQr("a".repeat(214))).toThrow(/too long/);
  });
  it("counts UTF-8 bytes, not characters", () => {
    expect(encodeQr("é".repeat(7)).version).toBe(1); // 14 bytes
    expect(encodeQr("é".repeat(8)).version).toBe(2); // 16 bytes
  });
});

/** An independent reader: the function patterns, the format, the data and its checks. */
function decode(modules: boolean[][]): { text: string; mask: number } {
  const size = modules.length;
  const version = (size - 17) / 4;
  const dark = (x: number, y: number) => modules[y]![x]!;
  // The format bits around the top-left finder, most significant first (ISO figure 25).
  const positions: [number, number][] = [
    [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  ];
  let format = 0;
  for (const [x, y] of positions) format = (format << 1) | (dark(x, y) ? 1 : 0);
  // ...and its copy split between the other two finders.
  let copy = 0;
  for (let i = 0; i < 7; i++) copy = (copy << 1) | (dark(8, size - 1 - i) ? 1 : 0);
  for (let i = 0; i < 8; i++) copy = (copy << 1) | (dark(size - 8 + i, 8) ? 1 : 0);
  expect(copy).toBe(format);
  const unmasked = format ^ 0x5412;
  expect(unmasked >> 13).toBe(0); // level M
  const mask = (unmasked >> 10) & 7;

  // Which modules carry data.
  const reserved = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const reserve = (x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x >= 0 && y >= 0 && x < size && y < size) reserved[y]![x] = true;
  };
  reserve(0, 0, 9, 9);
  reserve(size - 8, 0, 8, 9);
  reserve(0, size - 8, 9, 8);
  reserve(6, 0, 1, size);
  reserve(0, 6, size, 1);
  const align: number[] =
    version === 1 ? [] : { 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] }[version]!;
  for (const ay of align)
    for (const ax of align) {
      if ((ax === 6 && ay === 6) || (ax === 6 && ay === align[align.length - 1]) || (ay === 6 && ax === align[align.length - 1])) continue;
      reserve(ax - 2, ay - 2, 5, 5);
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) expect(dark(ax + dx, ay + dy)).toBe(Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  if (version >= 7) {
    reserve(size - 11, 0, 3, 6);
    reserve(0, size - 11, 6, 3);
  }
  const masked = (x: number, y: number) =>
    [
      (x + y) % 2 === 0,
      y % 2 === 0,
      x % 3 === 0,
      (x + y) % 3 === 0,
      (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
      ((x * y) % 2) + ((x * y) % 3) === 0,
      (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
      (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
    ][mask]!;

  // Read the codewords in the zigzag order, two columns at a time from the right.
  const bits: number[] = [];
  let upward = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++) {
      const y = upward ? size - 1 - i : i;
      for (const x of [right, right - 1]) if (!reserved[y]![x]) bits.push((dark(x, y) !== masked(x, y)) ? 1 : 0);
    }
    upward = !upward;
  }
  const codewords: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) codewords.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));

  // Level M blocks (ISO table 9): [error correction codewords per block, blocks].
  const [ecLen, blocks] = ([[10, 1], [16, 1], [26, 1], [18, 2], [24, 2], [16, 4], [18, 4], [22, 4], [22, 5], [26, 5]] as const)[version - 1]!;
  const total = codewords.length;
  const shortLen = Math.floor(total / blocks);
  const shorts = blocks - (total % blocks);
  const lens = Array.from({ length: blocks }, (_, b) => shortLen - ecLen + (b < shorts ? 0 : 1));
  const dataBlocks: number[][] = lens.map(() => []);
  const ecBlocks: number[][] = lens.map(() => []);
  let k = 0;
  for (let i = 0; i < Math.max(...lens); i++) for (let b = 0; b < blocks; b++) if (i < lens[b]!) dataBlocks[b]!.push(codewords[k++]!);
  for (let i = 0; i < ecLen; i++) for (let b = 0; b < blocks; b++) ecBlocks[b]!.push(codewords[k++]!);
  // Every block is a codeword: its syndromes at alpha^0 .. alpha^(ecLen-1) are all zero.
  for (let b = 0; b < blocks; b++) {
    const poly = [...dataBlocks[b]!, ...ecBlocks[b]!];
    for (let s = 0; s < ecLen; s++) {
      let acc = 0;
      for (const c of poly) acc = gmul(acc, EXP[s]!) ^ c;
      expect(acc).toBe(0);
    }
  }
  const data = dataBlocks.flat();
  const stream = data.flatMap((c) => Array.from({ length: 8 }, (_, i) => (c >> (7 - i)) & 1));
  const read = (from: number, n: number) => stream.slice(from, from + n).reduce((a, b) => (a << 1) | b, 0);
  expect(read(0, 4)).toBe(0b0100); // byte mode
  const countBits = version < 10 ? 8 : 16;
  const count = read(4, countBits);
  const bytes = Array.from({ length: count }, (_, i) => read(4 + countBits + 8 * i, 8));
  return { text: new TextDecoder().decode(new Uint8Array(bytes)), mask };
}

describe("encodeQr", () => {
  it("draws the finder and timing patterns and the dark module", () => {
    const { modules, version } = encodeQr("otpauth://totp/ACUBE");
    const size = modules.length;
    expect(size).toBe(17 + 4 * version);
    for (const [ox, oy] of [[0, 0], [size - 7, 0], [0, size - 7]] as const)
      for (let dy = 0; dy < 7; dy++)
        for (let dx = 0; dx < 7; dx++) {
          const d = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
          expect(modules[oy + dy]![ox + dx]).toBe(d !== 2);
        }
    for (let i = 8; i < size - 8; i++) {
      expect(modules[6]![i]).toBe(i % 2 === 0);
      expect(modules[i]![6]).toBe(i % 2 === 0);
    }
    expect(modules[size - 8]![8]).toBe(true);
  });

  it("reads back what it encoded, for an authenticator link at every size", () => {
    const uri =
      "otpauth://totp/ACUBE%20HRMS:asha%40tenant-a.example?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=ACUBE%20HRMS&algorithm=SHA1&digits=6&period=30";
    const texts = ["", "A", "HELLO WORLD", "a".repeat(14), "x".repeat(60), uri, "z".repeat(150), "q".repeat(213), "நிலா@example"];
    const masks = new Set<number>();
    for (const t of texts) {
      const { modules } = encodeQr(t);
      const got = decode(modules);
      expect(got.text).toBe(t);
      masks.add(got.mask);
    }
    expect(masks.size).toBeGreaterThan(1); // the mask is chosen, not fixed
  });

  it("writes the version information from version 7", () => {
    const { modules, version } = encodeQr("v".repeat(110));
    expect(version).toBe(7);
    const size = modules.length;
    let a = 0;
    let b = 0;
    for (let i = 17; i >= 0; i--) {
      a = (a << 1) | (modules[Math.floor(i / 3)]![size - 11 + (i % 3)] ? 1 : 0);
      b = (b << 1) | (modules[size - 11 + (i % 3)]![Math.floor(i / 3)] ? 1 : 0);
    }
    expect(a).toBe(0x07c94);
    expect(b).toBe(0x07c94);
  });
});

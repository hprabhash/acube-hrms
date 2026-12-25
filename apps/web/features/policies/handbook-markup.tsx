// The handbook's markup (D-66; apps/api/internal/policies/handbook_text.go), drawn in the browser as
// React elements and text nodes only, never as HTML (no dangerouslySetInnerHTML anywhere):
//
//   ## Heading        a section heading
//   - item            a bullet
//   1. item           a numbered item (any number, then ". ")
//   > note            a note
//   | a | b |         a table row (the first row is the header; a |---| row is optional)
//   (blank line)      ends a paragraph; other lines join the paragraph they are in
//
// Inline, **bold** and [text](target) links. The text is tokenised once: every link span is found
// first over the whole line and decided on its own with a strict check (safeHref: https:// or the
// app's own "/path"); only then are the "**" markers read, outside the link spans. So no target can
// hide behind a bold marker, and anything else (javascript:, data:, http:, //host, raw HTML) is
// shown as the literal text it is. The API refuses HTML on saving as well; this is the second wall.
import { Fragment, type ReactNode } from "react";
import { Info } from "lucide-react";

export type Block =
  | { kind: "paragraph" | "heading" | "bullet" | "note"; text: string }
  | { kind: "numbered"; number: string; text: string }
  | { kind: "table"; rows: string[][] };

export type Span = { text: string; bold: boolean; href?: string };

const NUMBERED = /^([0-9]{1,4})\. (.*)$/;
const LINK = /\[([^\]\n]*)\]\(([^)\n]*)\)/g;
const HTTPS = /^https:\/\/[^\s"'<>\\]+$/;
const APP_PATH = /^\/(?!\/)[^\s"'<>\\]*$/;

/** The link target if it is https:// or a path of the app ("/x", never "//host"); else null. */
export function safeHref(target: string): string | null {
  if (HTTPS.test(target) && !/^https:\/\/[/\\]/.test(target)) return target;
  if (APP_PATH.test(target)) return target;
  return null;
}

const separatorRow = (cells: string[]) => cells.length > 0 && cells.every((c) => c.includes("-") && c.replace(/[-: ]/g, "") === "");

/** A body's blocks, as the API parses them for the PDF. Unknown shapes are paragraphs. */
export function parseBody(body: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  let table: string[][] = [];
  const flushPara = () => {
    if (para.length) out.push({ kind: "paragraph", text: para.join(" ") });
    para = [];
  };
  const flushTable = () => {
    if (table.length) out.push({ kind: "table", rows: table });
    table = [];
  };
  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (line.length >= 2 && line.startsWith("|") && line.endsWith("|")) {
      flushPara();
      const cells = line.slice(1, -1).split("|").map((c) => c.trim());
      if (!separatorRow(cells)) table.push(cells);
      continue;
    }
    flushTable();
    if (line === "") flushPara();
    else if (line.startsWith("## ")) {
      flushPara();
      out.push({ kind: "heading", text: line.slice(3).trim() });
    } else if (line.startsWith("- ")) {
      flushPara();
      out.push({ kind: "bullet", text: line.slice(2).trim() });
    } else if (line.startsWith("> ") || line === ">") {
      flushPara();
      out.push({ kind: "note", text: line.slice(1).trim() });
    } else {
      const m = NUMBERED.exec(line);
      if (m) {
        flushPara();
        out.push({ kind: "numbered", number: m[1]!, text: m[2]!.trim() });
      } else para.push(line);
    }
  }
  flushPara();
  flushTable();
  return out;
}

type Token = { kind: "plain"; text: string } | { kind: "literal"; text: string } | { kind: "link"; text: string; href: string };

/** Inline text as spans: bold or not, and a link's safe target. A "**" without its pair is text. */
export function parseInline(text: string): Span[] {
  // 1. Every link span, once, over the whole text; each target decided on its own.
  const tokens: Token[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    const start = m.index ?? 0;
    if (start > at) tokens.push({ kind: "plain", text: text.slice(at, start) });
    const label = m[1] ?? "";
    const target = (m[2] ?? "").trim();
    const href = safeHref(target);
    tokens.push(href ? { kind: "link", text: label || target, href } : { kind: "literal", text: m[0] });
    at = start + m[0].length;
  }
  if (at < text.length) tokens.push({ kind: "plain", text: text.slice(at) });

  // 2. The bold markers, outside the link spans only. An odd one out (the last) stays text.
  const markers = tokens.reduce((n, t) => n + (t.kind === "plain" ? t.text.split("**").length - 1 : 0), 0);
  let left = markers % 2 === 1 ? markers - 1 : markers;
  let bold = false;
  const out: Span[] = [];
  const add = (s: string, b: boolean, href?: string) => {
    if (!s) return;
    const last = out[out.length - 1];
    if (!href && last && !last.href && last.bold === b) last.text += s;
    else out.push(href ? { text: s, bold: b, href } : { text: s, bold: b });
  };
  for (const t of tokens) {
    if (t.kind === "link") add(t.text, bold, t.href);
    else if (t.kind === "literal") add(t.text, bold);
    else {
      const parts = t.text.split("**");
      parts.forEach((p, i) => {
        if (i > 0) {
          if (left > 0) {
            left--;
            bold = !bold;
          } else add("**", bold);
        }
        add(p, bold);
      });
    }
  }
  return out;
}

/** A body's plain text (for searching chapters). */
export function bodyText(body: string): string {
  const inline = (s: string) => parseInline(s).map((x) => x.text).join("");
  return parseBody(body)
    .map((b) => (b.kind === "table" ? b.rows.map((r) => r.map(inline).join(" ")).join(" ") : inline(b.text)))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((s, i) => {
        let node: ReactNode = s.text;
        if (s.href) {
          node = s.href.startsWith("https://") ? (
            <a href={s.href} target="_blank" rel="noopener noreferrer" className="font-medium text-ac-primary underline-offset-2 hover:underline">
              {s.text}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            <a href={s.href} className="font-medium text-ac-primary underline-offset-2 hover:underline">
              {s.text}
            </a>
          );
        }
        return <Fragment key={i}>{s.bold ? <strong className="font-semibold text-ac-fg">{node}</strong> : node}</Fragment>;
      })}
    </>
  );
}

const textClass = "text-[15px] leading-[1.7] text-ac-fg-2";

function Table({ rows }: { rows: string[][] }) {
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => [...r, ...Array<string>(width - r.length).fill("")];
  const [head, ...body] = rows;
  return (
    <div role="region" aria-label="Table" tabIndex={0} className="my-1 mb-3.5 overflow-x-auto rounded-[10px] border border-ac-border outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
      <table className="w-full border-collapse text-left text-[14px] leading-normal">
        <thead className="bg-ac-surface-2">
          <tr>
            {pad(head!).map((c, i) => (
              <th key={i} scope="col" className="px-3.5 py-2.5 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase [&:not(:first-child)]:border-l [&:not(:first-child)]:border-ac-border">
                <Inline text={c} />
              </th>
            ))}
          </tr>
        </thead>
        {body.length > 0 && (
          <tbody>
            {body.map((r, ri) => (
              <tr key={ri} className="border-t border-ac-border">
                {pad(r).map((c, i) => (
                  <td key={i} className="px-3.5 py-2.5 align-top text-ac-fg-2 [&:not(:first-child)]:border-l [&:not(:first-child)]:border-ac-border">
                    <Inline text={c} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        )}
      </table>
    </div>
  );
}

/** A chapter's body, drawn from its markup. `headingLevel` is the level of its "## " headings. */
export function ChapterBody({ body, headingLevel = 4 }: { body: string; headingLevel?: 3 | 4 | 5 }) {
  const blocks = parseBody(body);
  const H = `h${headingLevel}` as "h3" | "h4" | "h5";
  const out: ReactNode[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.kind === "bullet" || b.kind === "numbered") {
      const kind = b.kind;
      const items: Block[] = [];
      while (i < blocks.length && blocks[i]!.kind === kind) items.push(blocks[i++]!);
      i--;
      const lis = items.map((it, j) => (
        <li key={j} className="mb-1">
          <Inline text={(it as { text: string }).text} />
        </li>
      ));
      out.push(
        kind === "bullet" ? (
          <ul key={i} className={`${textClass} mb-3 list-disc pl-5`}>
            {lis}
          </ul>
        ) : (
          <ol key={i} start={Number((items[0] as { number: string }).number)} className={`${textClass} mb-3 list-decimal pl-6`}>
            {lis}
          </ol>
        ),
      );
    } else if (b.kind === "heading")
      out.push(
        <H key={i} className="mt-6 mb-2 text-[17px] leading-6 font-semibold text-ac-fg">
          <Inline text={b.text} />
        </H>,
      );
    else if (b.kind === "note")
      out.push(
        <div key={i} role="note" className="mb-3 flex gap-2.5 rounded-lg bg-ac-primary-soft px-3.5 py-3 text-[14px] leading-[1.6] text-ac-fg-2">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-primary" />
          <span className="min-w-0">
            <Inline text={b.text} />
          </span>
        </div>,
      );
    else if (b.kind === "table") out.push(<Table key={i} rows={b.rows} />);
    else
      out.push(
        <p key={i} className={`${textClass} mb-3 break-words`}>
          <Inline text={b.text} />
        </p>,
      );
  }
  return <div className="min-w-0">{out}</div>;
}

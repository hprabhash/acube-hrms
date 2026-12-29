// A setting's source in the words of the people who read it (IMP-429). The API names where a value
// comes from with the project's own references (decision numbers, rule codes, design files); those
// mean nothing on a company's screen. They are dropped here, for display only: whether the value is
// provisional, who still confirms it, and every law and notification stay as they are.

const CODE = /\b(?:IMP|BR|ADR|AUTH|TIME|KL|UX|D|X|Z)-[A-Z0-9]+(?:-[A-Z0-9]+)*[a-z]?\b(?: \(\d+\))?/g;
const ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const inWords = (s: string) => s.replace(ISO, (_, y: string, m: string, d: string) => `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`);

/** What only the project can read: a decision, a design file, a research file or a rule code. */
const ours = (part: string) =>
  /^(?:the )?owner (?:decisions?|directives?)\b/i.test(part) ||
  /^design\b/i.test(part) ||
  /\.(?:dc\.html|md)\b/.test(part) ||
  /^(?:F\d+|(?:amending )?items? \d.*)$/.test(part) ||
  part.replace(CODE, "").replace(/\b(?:and|open|to)\b/g, "").trim() === "";
/** What only follows one of those: its date, or a further item number. */
const follows = (part: string) => /^(?:read )?\d{4}-\d{2}-\d{2}$/.test(part) || /^\d+$/.test(part);

function plainNote(inside: string): string {
  let dropped = false;
  const kept = inside.split(/(?<=[;,]) /).filter((raw) => {
    const part = raw.replace(/[;,]$/, "").trim();
    dropped = ours(part) || (dropped && follows(part));
    return !dropped;
  });
  return kept.join(" ").replace(CODE, "").replace(/\s{2,}/g, " ").replace(/[;,\s]+$/, "").trim();
}

export function plainSource(source: string): string {
  if (!source) return source;
  const text = source
    .replace(/The design's/g, "The standard")
    .replace(/^Design \d{4}-\d{2}-\d{2}(?: \([^()]*\))?(?:; |$)/, "")
    // Our own research notes, by date and item number.
    .replace(/: research \d{4}-\d{2}-\d{2}(?: items? \d+(?: and \d+)?)?, /g, ": ")
    .replace(/[:;,] research \d{4}-\d{2}-\d{2}(?: items? \d+(?: and \d+)?)?(?=[;,.]|$)/g, "")
    // A decision that leads the source: the day it was made (the last, when it names several).
    .replace(/\bOwner decisions?\b[^;:]*/g, (lead) => {
      const last = lead.match(ISO)?.at(-1);
      return last ? `Default set on ${last}` : "Provisional default";
    })
    .replace(/ ?\(([^()]*)\)/g, (whole, inside: string) => {
      const note = plainNote(inside);
      return note === inside ? whole : note ? ` (${note})` : "";
    })
    .replace(/^(Default set on [\d-]+)((?:: [^;]*)?); provisional default\b/, "$1$2; provisional")
    .replace(CODE, "")
    .replace(/\s+([;:,.])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
  const words = inWords(text);
  return words ? words[0]!.toUpperCase() + words.slice(1) : "Provisional default";
}

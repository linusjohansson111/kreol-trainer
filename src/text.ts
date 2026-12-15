/** Normalizes a Kreol word for glossary and card lookups (ported from handoff/index.html). */
export function norm(word: string): string {
  return word
    .toLowerCase()
    .replace(/[?!…]/g, "")
    .replace(/^['’-]+|['’-]+$/g, "");
}

/** Escapes text for HTML. */
export function esc(s: unknown): string {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ] as string,
  );
}

export interface Token {
  t: string;
  /** True for a word (has a letter or digit); false or absent for spaces and punctuation. */
  w?: boolean;
}

const WORD = /[\p{L}\p{M}\p{N}'’-]+/gu;

/** Splits a subtitle line into words and the text between them, as the prototype does. */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  for (const m of text.matchAll(WORD)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ t: text.slice(last, i) });
    out.push({ t: m[0], w: /[\p{L}\p{N}]/u.test(m[0]) });
    last = i + m[0].length;
  }
  if (last < text.length) out.push({ t: text.slice(last) });
  return out;
}

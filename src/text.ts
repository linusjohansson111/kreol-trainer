/** Normalizes a Kreol word for glossary and card lookups (ported from handoff/index.html). */
export function norm(word: string): string {
  return word
    .toLowerCase()
    .replace(/[?!…]/g, "")
    .replace(/^['’-]+|['’-]+$/g, "");
}

import { norm } from "./text";

/** A user meaning from the `gloss` collection, keyed by the normalized word. */
export interface GlossRecord {
  w: string;
  en: string;
  src?: string;
}

/**
 * Looks up English meanings for subtitle words: the user's own meanings first, then the
 * glossary built from single-word cards and `data/glossary.txt`.
 */
export class Glossary {
  constructor(
    private user: () => Record<string, GlossRecord | undefined>,
    private base: () => Map<string, string>,
  ) {}

  private gl(w: string): string | null {
    const n = norm(w);
    const u = this.user()[n];
    return u ? u.en : (this.base().get(n) ?? null);
  }

  /** The meaning, including the prototype's "-la" (the …) and compound (a + b) rules. */
  meaning(w: string): string | null {
    const m = this.gl(w);
    if (m) return m;
    const n = norm(w);
    if (/-la$/.test(n)) {
      const head = this.gl(n.slice(0, -3));
      if (head) return `the ${head}`;
    }
    if (/[-'’]/.test(n)) {
      const ps = n.split(/[-'’]/).filter(Boolean);
      const ms = ps.map((p) => {
        if (p === "nn") return "have (done)";
        const g = this.gl(p);
        return g ? g.split(" / ")[0] : null;
      });
      if (ps.length > 1 && ms.every(Boolean)) return ms.join(" + ");
    }
    return null;
  }
}

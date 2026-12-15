/** A card as the app shows it: a built-in card with any user edits applied, or a custom card. */
export interface Card {
  id: string;
  kr: string;
  ipa: string;
  en: string;
  note: string;
  group: string;
  builtin: boolean;
}

/** A `cards` collection record (without the sync timestamp). */
export interface CardRecord {
  kr?: string;
  en?: string;
  ipa?: string;
  note?: string;
  group?: string;
  custom?: true;
  hidden?: true;
}

export const MY_CARDS = "My cards";

/** Parses `data/deck.txt`: `id|kr|ipa|en|note` lines, `#Group` lines set the group. */
export function parseDeck(raw: string): Card[] {
  const out: Card[] = [];
  let group = "";
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    if (line.startsWith("#")) {
      group = line.slice(1).trim();
      continue;
    }
    const [id, kr, ipa, en, note] = line.split("|");
    out.push({
      id,
      kr,
      ipa: ipa ?? "",
      en: en ?? "",
      note: note ?? "",
      group,
      builtin: true,
    });
  }
  return out;
}

/** Parses `data/glossary.txt`: `kr|en` lines. */
export function parseGlossary(raw: string): [string, string][] {
  const out: [string, string][] = [];
  for (const line of raw.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const i = line.indexOf("|");
    if (i > 0) out.push([line.slice(0, i), line.slice(i + 1)]);
  }
  return out;
}

/**
 * The cards in study order: built-in cards (user edits applied, hidden ones left out),
 * then custom cards in the order they were added.
 */
export function mergeCards(
  built: Card[],
  records: Record<string, CardRecord>,
): Card[] {
  const out: Card[] = [];
  for (const b of built) {
    const o = records[b.id];
    if (o?.hidden) continue;
    out.push(o ? { ...b, ...pickCard(o), id: b.id, builtin: true } : b);
  }
  const custom = Object.entries(records)
    .filter(([, c]) => c.custom && !c.hidden)
    .sort(([a], [b]) => idTime(a) - idTime(b));
  for (const [id, c] of custom) {
    out.push({
      id,
      kr: c.kr ?? "",
      ipa: c.ipa ?? "",
      en: c.en ?? "",
      note: c.note ?? "",
      group: c.group || MY_CARDS,
      builtin: false,
    });
  }
  return out;
}

function pickCard(o: CardRecord): Partial<Card> {
  const p: Partial<Card> = {};
  if (o.kr != null) p.kr = o.kr;
  if (o.en != null) p.en = o.en;
  if (o.ipa != null) p.ipa = o.ipa;
  if (o.note != null) p.note = o.note;
  return p;
}

/** The base36 time suffix of a custom id (`c-<slug>-<time>`), for ordering. */
function idTime(id: string): number {
  const t = parseInt(id.slice(id.lastIndexOf("-") + 1), 36);
  return Number.isFinite(t) ? t : 0;
}

/** Slug used in card ids (same rule as the prototype's built-in ids). */
export function slug(kr: string): string {
  return kr
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** A new custom card id: `c-<slug>-<base36 time>`, never colliding with `b-` ids. */
export function customId(kr: string, now = Date.now()): string {
  return `c-${slug(kr) || "card"}-${now.toString(36)}`;
}

/**
 * The tap-to-translate glossary built from cards and the extra glossary, as in the prototype:
 * single-word cards first (a later card overwrites an earlier one), then glossary entries fill gaps.
 */
export function buildGlossary(
  cards: Card[],
  extra: [string, string][],
): Map<string, string> {
  const bg = new Map<string, string>();
  for (const c of cards) {
    if (/\s/.test(c.kr.trim())) continue;
    bg.set(c.kr.toLowerCase().replace(/[?!…]/g, "").replace(/^-/, ""), c.en);
  }
  for (const [k, v] of extra) if (!bg.has(k)) bg.set(k, v);
  return bg;
}

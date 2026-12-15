import { describe, expect, it } from "vitest";
import deckRaw from "../data/deck.txt?raw";
import glossRaw from "../data/glossary.txt?raw";
import {
  buildGlossary,
  type Card,
  customId,
  mergeCards,
  parseDeck,
  parseGlossary,
} from "./deck";

const built = parseDeck(deckRaw);

describe("parseDeck", () => {
  it("builds 1,206 cards in file order with their groups", () => {
    expect(built).toHaveLength(1206);
    expect(built[0]).toEqual({
      id: "b-mo",
      kr: "mo",
      ipa: "mo",
      en: "I / my",
      note: "",
      group: "Top 100",
      builtin: true,
    });
    expect(built[1].note).toBe("Mo pa konpran = I don't understand.");
    expect(built.at(-1)?.kr).toBe("fer lapes");
    expect([...new Set(built.map((c) => c.group))]).toEqual([
      "Top 100",
      "Words 101–250",
      "Words 251–500",
      "Words 501–1000",
      "Phrases",
    ]);
    expect(built.filter((c) => c.group === "Top 100")).toHaveLength(100);
    expect(new Set(built.map((c) => c.id)).size).toBe(1206);
    expect(built.every((c) => c.id.startsWith("b-"))).toBe(true);
  });
});

describe("mergeCards", () => {
  const few = built.slice(0, 3);
  it("applies edits, keeps ids, leaves hidden cards out and appends custom cards in order", () => {
    const cards = mergeCards(few, {
      "b-mo": { kr: "Mo", en: "I", ipa: "mo", note: "edited" },
      "b-pa": { hidden: true },
      "c-zwe-mzz": { kr: "zwe", en: "to play", custom: true },
      "c-dilo-mzy": {
        kr: "dilo",
        en: "water",
        custom: true,
        group: "From listening",
      },
      "c-gone-n00": { kr: "x", en: "y", custom: true, hidden: true },
    });
    expect(cards.map((c: Card) => [c.id, c.kr, c.group])).toEqual([
      ["b-mo", "Mo", "Top 100"],
      ["b-li", "li", "Top 100"],
      ["c-dilo-mzy", "dilo", "From listening"],
      ["c-zwe-mzz", "zwe", "My cards"],
    ]);
    expect(cards[0].note).toBe("edited");
    expect(cards[2].builtin).toBe(false);
  });
});

describe("customId", () => {
  it("is c-<slug>-<base36 time>", () => {
    expect(customId("Ki manyer?", 1765000000000)).toBe(
      `c-ki-manyer-${(1765000000000).toString(36)}`,
    );
    expect(customId("Ki manyer?").startsWith("b-")).toBe(false);
  });
});

describe("buildGlossary", () => {
  it("uses single-word cards (later ones win) and fills gaps from the glossary", () => {
    const bg = buildGlossary(built, parseGlossary(glossRaw));
    expect(bg.get("la")).toBe("the (after the noun)");
    expect(bg.get("manze")).toBe("to eat");
    expect(bg.get("moris")).toBe("Mauritius");
    expect(bg.has("ki manyer")).toBe(false);
  });
});

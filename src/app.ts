import deckRaw from "../data/deck.txt?raw";
import glossRaw from "../data/glossary.txt?raw";
import { ClipPlayer, clipUrl, loadManifest, type Manifest } from "./audio";
import {
  buildGlossary,
  type Card,
  type CardRecord,
  mergeCards,
  parseDeck,
  parseGlossary,
} from "./deck";
import { Glossary, type GlossRecord } from "./gloss";
import { type Srs, today } from "./scheduler";
import { Store } from "./store";
import { Syncer } from "./sync";
import { norm } from "./text";

export interface Settings {
  /** Card front: Kreol ("kr") or English ("en"). */
  dir: "kr" | "en";
  newPerDay: number;
  /** Play the Kreol side's clip when it is shown. */
  autoplay: boolean;
  cc: boolean;
  kara: boolean;
  loop: boolean;
  pauseEach: boolean;
  speed: number;
}

const DEFAULTS: Settings = {
  dir: "kr",
  newPerDay: 20,
  autoplay: true,
  cc: true,
  kara: true,
  loop: false,
  pauseEach: false,
  speed: 1,
};

/** Shared state and data access for the views. */
export class App {
  readonly store = new Store();
  readonly syncer = new Syncer(this.store);
  readonly player = new ClipPlayer();
  readonly base = import.meta.env.BASE_URL;
  manifest: Manifest | null = null;
  private built = parseDeck(deckRaw);
  private extra = parseGlossary(glossRaw);
  private cardsCache: Card[] | null = null;
  private glossCache: Map<string, string> | null = null;
  readonly glossary = new Glossary(
    () => this.store.all<GlossRecord>("gloss"),
    () => {
      this.glossCache ??= buildGlossary(this.cards(), this.extra);
      return this.glossCache;
    },
  );

  constructor() {
    this.store.onChange(() => {
      this.cardsCache = null;
      this.glossCache = null;
    });
  }

  async loadAudio(): Promise<void> {
    this.manifest = await loadManifest(this.base);
  }

  /** Every visible card in study order. */
  cards(): Card[] {
    this.cardsCache ??= mergeCards(
      this.built,
      this.store.all<CardRecord>("cards"),
    );
    return this.cardsCache;
  }

  card(id: string): Card | undefined {
    return this.cards().find((c) => c.id === id);
  }

  cardRecord(id: string): CardRecord | undefined {
    return this.store.get<CardRecord>("cards", id);
  }

  srsAll(): Record<string, Srs> {
    return this.store.all<Srs>("srs");
  }

  settings(): Settings {
    const s = this.store.get<Partial<Settings>>("meta", "settings");
    return { ...DEFAULTS, ...(s ?? {}) };
  }

  setSettings(p: Partial<Settings>): void {
    this.store.put("meta", "settings", { ...this.settings(), ...p });
  }

  /** New cards introduced today ("Learn 10 more" lowers it). */
  dayN(): number {
    const d = this.store.get<{ d: string; n: number }>("meta", "day");
    return d && d.d === today() ? d.n : 0;
  }

  setDayN(n: number): void {
    this.store.put("meta", "day", { d: today(), n });
  }

  newLeft(): number {
    return Math.max(0, this.settings().newPerDay - this.dayN());
  }

  /** The card's clip URL, or null while its audio is pending. */
  clip(card: Card): string | null {
    return clipUrl(this.manifest, card, this.base);
  }

  /** The clip of the card whose Kreol matches a subtitle word, if any. */
  wordClip(word: string): string | null {
    const n = norm(word);
    for (const c of this.cards()) {
      if (norm(c.kr) !== n) continue;
      const u = this.clip(c);
      if (u) return u;
    }
    return null;
  }

  play(card: Card): boolean {
    const u = this.clip(card);
    if (u) this.player.play(u);
    return !!u;
  }
}

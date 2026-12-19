import deckRaw from "../data/deck.txt?raw";
import { ClipPlayer, clipUrl, MANIFEST, type Manifest } from "./audio";
import { type Card, type CardRecord, mergeCards, parseDeck } from "./deck";
import { type Srs, today } from "./scheduler";
import { Store } from "./store";
import { Syncer } from "./sync";

export interface Settings {
  /** Card front: Kreol ("kr") or English ("en"). */
  dir: "kr" | "en";
  newPerDay: number;
  /** Play the Kreol side's clip when it is shown. */
  autoplay: boolean;
}

const DEFAULTS: Settings = {
  dir: "kr",
  newPerDay: 20,
  autoplay: true,
};

/** Shared state and data access for the views. */
export class App {
  readonly store = new Store();
  readonly syncer = new Syncer(this.store);
  readonly base = import.meta.env.BASE_URL;
  manifest: Manifest | null = MANIFEST;
  private built = parseDeck(deckRaw);
  private cardsCache: Card[] | null = null;

  constructor(readonly player = new ClipPlayer()) {
    this.store.onChange(() => {
      this.cardsCache = null;
    });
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

  /** Decode the clips of the current card and the next 5. */
  prefetchQueue(queue: string[]): void {
    this.prefetch(queue.slice(0, 6));
  }

  /** Decode the clips of cards about to be tapped, so their speakers sound at once. */
  prefetch(ids: string[]): void {
    const urls = [];
    for (const id of ids) {
      const c = this.card(id);
      const u = c && this.clip(c);
      if (u) urls.push(u);
    }
    this.player.prefetch(urls);
  }

  play(card: Card): boolean {
    const u = this.clip(card);
    if (u) this.player.play(u);
    return !!u;
  }
}

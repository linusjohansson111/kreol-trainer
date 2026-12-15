/** `audio/manifest.json`, produced by card-audio. */
export interface Manifest {
  voice: string;
  clips: Record<string, { file: string; text: string }>;
}

/** The clip URL for a card, only when its manifest entry was generated from the card's current kr. */
export function clipUrl(
  manifest: Manifest | null,
  card: { id: string; kr: string },
  base = "",
): string | null {
  const e = manifest?.clips?.[card.id];
  return e && e.text === card.kr ? `${base}audio/${e.file}` : null;
}

export async function loadManifest(base: string): Promise<Manifest | null> {
  try {
    const r = await fetch(`${base}audio/manifest.json`, { cache: "no-cache" });
    if (!r.ok) return null;
    const m = (await r.json()) as Manifest;
    return m && typeof m.clips === "object" ? m : null;
  } catch {
    return null;
  }
}

/** One shared audio element: iOS lets it keep playing programmatically once a tap started it. */
export class ClipPlayer {
  private el = new Audio();

  constructor() {
    this.el.preload = "auto";
  }

  play(url: string): void {
    const abs = new URL(url, document.baseURI).href;
    if (this.el.src !== abs) this.el.src = abs;
    else this.el.currentTime = 0;
    this.el.play().catch(() => {
      /* autoplay blocked until the first tap: ignore */
    });
  }

  stop(): void {
    this.el.pause();
  }
}

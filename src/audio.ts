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

/** What ClipPlayer needs from the browser; tests pass fakes. */
export interface AudioEnv {
  /** A new AudioContext, or null when Web Audio is unavailable. */
  context(): AudioContext | null;
  /** A clip's bytes (served from the precache). */
  load(url: string): Promise<ArrayBuffer>;
  /** The media element for the fallback path. */
  element(): HTMLAudioElement;
}

const browser: AudioEnv = {
  context() {
    if (typeof AudioContext === "undefined") return null;
    // Clips play with the silent switch on, as the <audio> element did (Safari 16.4+).
    const s = (navigator as Navigator & { audioSession?: { type: string } })
      .audioSession;
    if (s) s.type = "playback";
    try {
      return new AudioContext();
    } catch {
      return null;
    }
  },
  async load(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r.arrayBuffer();
  },
  element() {
    const el = new Audio();
    el.preload = "auto";
    return el;
  },
};

/**
 * Plays card clips. Clips are decoded ahead of a tap, so playing one only starts an
 * AudioBufferSourceNode: no network, no decoding, no media pipeline. The shared <audio>
 * element plays when Web Audio is unavailable or isn't running yet, or a clip won't decode.
 */
export class ClipPlayer {
  /** Undefined until first needed; null when Web Audio is unavailable. */
  private ctx: AudioContext | null | undefined;
  /** Decoded clips, least recently used first. */
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  /** Clips that failed to decode: the <audio> element plays them. */
  private broken = new Set<string>();
  private node: AudioBufferSourceNode | null = null;
  private el: HTMLAudioElement | null = null;
  private elUrl = "";
  /** Bumped by every play or stop, so a clip that finishes loading late doesn't start. */
  private turn = 0;
  /** Inside a speaker's pointerdown, where the <audio> element can't play on iOS. */
  private early = false;
  /** A play inside pointerdown that needs the element: left to the click. */
  private deferred = false;

  constructor(
    private env: AudioEnv = browser,
    private limit = 100,
  ) {}

  private audio(): AudioContext | null {
    if (this.ctx === undefined) this.ctx = this.env.context();
    return this.ctx;
  }

  /** True when a clip can start at once: Web Audio is running (iOS needs a tap for that). */
  instant(): boolean {
    return this.audio()?.state === "running";
  }

  /** Resume Web Audio on every user gesture until it runs (iOS suspends it at launch and after an interruption). */
  unlockOn(target: EventTarget): void {
    const resume = () => {
      const ctx = this.audio();
      if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    };
    for (const t of ["pointerdown", "touchend", "click", "keydown"])
      target.addEventListener(t, resume, { capture: true, passive: true });
  }

  /**
   * Speaker buttons matching `sel` inside `root` call `play` on pointerdown once Web Audio
   * runs, so a tap sounds before the finger lifts, and the click that ends that tap is
   * ignored. Otherwise (the first tap after launch, no Web Audio, keyboard, VoiceOver) the
   * click plays, inside the gesture iOS requires. Other click handlers should skip these buttons.
   */
  speakers(
    root: EventTarget,
    sel: string,
    play: (btn: HTMLElement) => void,
  ): void {
    let played: Element | null = null;
    const hit = (e: Event) =>
      (e.target as Element | null)?.closest?.<HTMLElement>(sel) ?? null;
    root.addEventListener("pointerdown", (e) => {
      const p = e as PointerEvent;
      const b = p.isPrimary && p.button === 0 && this.instant() ? hit(e) : null;
      played = null;
      if (!b) return;
      this.early = true;
      this.deferred = false;
      try {
        play(b);
      } finally {
        this.early = false;
      }
      if (!this.deferred) played = b;
    });
    // The touch became a scroll: silence the clip it started.
    root.addEventListener("pointercancel", () => {
      if (played) this.stop();
      played = null;
    });
    // A press that ends off the button gets no click: forget it.
    root.addEventListener("pointerup", (e) => {
      if (hit(e) !== played) played = null;
    });
    root.addEventListener("click", (e) => {
      const b = hit(e);
      if (!b) return;
      if (b === played) played = null;
      else play(b);
    });
  }

  /** Fetch and decode clips about to be tapped. */
  prefetch(urls: Iterable<string>): void {
    const ctx = this.audio();
    if (ctx) for (const u of urls) void this.load(ctx, u);
  }

  play(url: string): void {
    this.stop();
    const ctx = this.audio();
    const buf = this.buffers.get(url);
    if (ctx?.state === "running" && buf) {
      this.start(ctx, buf);
      this.keep(url, buf);
      return;
    }
    if (!ctx || ctx.state !== "running" || this.broken.has(url)) {
      if (this.early) this.deferred = true;
      else this.playElement(url);
      return;
    }
    // Not decoded yet: wait for it, unless another clip is asked for meanwhile.
    const turn = this.turn;
    void this.load(ctx, url).then((b) => {
      if (turn !== this.turn) return;
      if (b) this.start(ctx, b);
      else this.playElement(url);
    });
  }

  stop(): void {
    this.turn++;
    if (this.node) {
      this.node.stop();
      this.node.disconnect();
      this.node = null;
    }
    this.el?.pause();
  }

  private start(ctx: AudioContext, buf: AudioBuffer): void {
    const n = ctx.createBufferSource();
    n.buffer = buf;
    n.connect(ctx.destination);
    n.start();
    this.node = n;
  }

  private playElement(url: string): void {
    this.el ??= this.env.element();
    if (this.elUrl !== url) {
      this.el.src = url;
      this.elUrl = url;
    } else this.el.currentTime = 0;
    this.el.play().catch(() => {
      /* autoplay blocked until the first tap: ignore */
    });
  }

  private load(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
    const hit = this.buffers.get(url);
    if (hit) {
      this.keep(url, hit);
      return Promise.resolve(hit);
    }
    let p = this.loading.get(url);
    if (!p) {
      p = this.env
        .load(url)
        .then(
          (bytes) =>
            ctx.decodeAudioData(bytes).then(
              (b) => {
                this.keep(url, b);
                return b;
              },
              () => {
                this.broken.add(url);
                return null;
              },
            ),
          () => null,
        )
        .finally(() => this.loading.delete(url));
      this.loading.set(url, p);
    }
    return p;
  }

  /** Mark a clip most recently used, evicting the least recently used over the limit. */
  private keep(url: string, buf: AudioBuffer): void {
    this.buffers.delete(url);
    this.buffers.set(url, buf);
    for (const k of this.buffers.keys()) {
      if (this.buffers.size <= this.limit) break;
      this.buffers.delete(k);
    }
  }
}

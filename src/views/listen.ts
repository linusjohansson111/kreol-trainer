import { ICON } from "../icons";
import {
  fmtBytes,
  fmtDate,
  fmtDur,
  type LibItem,
  Library,
  LibraryError,
  SOURCES,
  type Source,
} from "../library";
import { findLine, findPrev, findWord, fmt, type Line } from "../subs";
import { esc } from "../text";
import { $, $$, closeSheet, openSheet, toast, typing } from "../ui";

/** How long the transcript stops following playback after the user scrolls it. */
const HOLD_MS = 4000;

/**
 * The Listen tab: the media gist's reviewed recordings, and a play-only player whose transcript
 * marks each word as it's said. Tapping a word swaps it for its English meaning.
 */
export class ListenView {
  private root = $("#v-listen");
  private vid!: HTMLVideoElement;
  private url: string | null = null;
  /** The recording open in the player. */
  private open: { item: LibItem; lines: Line[] } | null = null;
  private lineIdx = -1;
  /** "line:word" of the word being said, if any. */
  private wordKey: string | null = null;
  /** Words showing their English meaning. */
  private shown = new Set<string>();
  private raf = 0;
  /** The transcript follows playback again after this time (ms), once the user scrolled it. */
  private holdUntil = 0;
  private lib = new Library();
  private src: Source | "all" = "all";
  /** The recordings list is out of date (changed while it wasn't on screen). */
  private libDirty = true;

  constructor(private visible: () => boolean) {
    this.root.innerHTML = `
      <div id="l-lib">
        <header class="page-head"><h1>Listen</h1></header>
        <h2 class="group-title">Library</h2>
        <div class="chips lib-filter" id="l-filter" role="group" aria-label="Source" hidden></div>
        <div id="l-lstatus" hidden></div>
        <ul class="clip-list" id="l-items"></ul>
      </div>
      <div id="l-player" hidden>
        <header class="page-head player-head">
          <button type="button" class="back" id="l-back">${ICON.chevronLeft}<span>Recordings</span></button>
          <h1 id="l-title"></h1>
          <p class="lib-tags" id="l-info"></p>
        </header>
        <div class="media is-audio">
          <video id="l-vid" playsinline preload="metadata"></video>
          <div class="audio-art">${ICON.wave}<span id="l-fname"></span></div>
        </div>
        <div class="stage" id="l-stage" aria-live="polite"></div>
        <div class="seek">
          <span id="l-cur">0:00</span>
          <input type="range" id="l-seek" min="0" max="1000" value="0" aria-label="Position">
          <span id="l-dur">0:00</span>
        </div>
        <div class="transport">
          <button type="button" class="icon-btn" id="l-prev" aria-label="Previous sentence">${ICON.prev}</button>
          <button type="button" class="play" id="l-play" aria-label="Play"></button>
          <button type="button" class="icon-btn" id="l-next" aria-label="Next sentence">${ICON.next}</button>
        </div>
        <h2 class="transcript-title">Transcript</h2>
        <ol class="transcript" id="l-trans"></ol>
      </div>`;
    this.vid = $<HTMLVideoElement>("#l-vid");
    this.bind();
    this.lib.onChange((id) => {
      if (!this.visible() || this.open) {
        this.libDirty = true;
        return;
      }
      if (id) this.updateRow(id);
      else this.renderLibrary();
    });
  }

  // ---------- recordings list ----------

  /** Called when the tab is shown: the library re-renders only when it changed. */
  show(): void {
    if (!this.open && this.libDirty) this.renderLibrary();
    void this.lib.refresh();
  }

  private renderLibrary(): void {
    this.libDirty = false;
    const L = this.lib;
    const items = L.items;
    const present = (Object.keys(SOURCES) as Source[]).filter((s) =>
      items.some((i) => i.source === s),
    );
    if (this.src !== "all" && !present.includes(this.src)) this.src = "all";
    const filter = $("#l-filter");
    filter.hidden = present.length < 2;
    filter.innerHTML = [
      ["all", "All"] as const,
      ...present.map((s) => [s, SOURCES[s]] as const),
    ]
      .map(
        ([k, name]) =>
          `<button type="button" class="chip" data-src="${k}" aria-pressed="${this.src === k}">${esc(name)}</button>`,
      )
      .join("");
    const st = $("#l-lstatus");
    const e = L.error;
    const settings = '<a class="btn small" href="#settings">Open Settings</a>';
    let html = "";
    if (e?.kind === "network" && items.length)
      html = `<p class="lib-note">Offline. Showing the list saved on this device.</p>`;
    else if (e)
      html = `<div class="notice lib-notice"><p>${esc(e.message)}</p>${e.kind === "setup" ? settings : ""}</div>`;
    else if (L.missing)
      html = `<p class="lib-note">No gist named “Kreol trainer media” on your GitHub account yet. Recordings appear here once it exists.</p>`;
    else if (!items.length)
      html = `<p class="lib-note">Nothing to listen to yet. A recording appears here once Claude has checked it.</p>`;
    st.innerHTML = html;
    st.hidden = !html;
    $("#l-items").innerHTML = items
      .filter((i) => this.src === "all" || i.source === this.src)
      .map((i) => this.libRow(i))
      .join("");
  }

  private libState(it: LibItem): string {
    const p = this.lib.progress.get(it.id);
    if (p)
      return `Downloading ${Math.floor((p.got / Math.max(1, p.total)) * 100)}% of ${fmtBytes(p.total)}`;
    return this.lib.downloaded.has(it.id)
      ? `On this device, ${fmtBytes(it.bytes)}`
      : `${fmtBytes(it.bytes)} to download`;
  }

  private libRow(it: LibItem): string {
    const p = this.lib.progress.get(it.id);
    const t = esc(it.title);
    const side = p
      ? `<button type="button" class="icon-btn" data-lcancel aria-label="Stop downloading ${t}">${ICON.close}</button>`
      : this.lib.downloaded.has(it.id)
        ? `<button type="button" class="icon-btn" data-lrm aria-label="Remove the download of ${t}">${ICON.trash}</button>`
        : "";
    return `<li class="clip-row" data-lib="${esc(it.id)}">
      <button type="button" class="row-main" data-lopen>
        <span class="clip-title">${t}</span>
        <span class="clip-meta">${esc(fmtDate(it.date))} · ${esc(fmtDur(it.durationSec))} · <span class="lib-state">${this.libState(it)}</span></span>
        ${it.credit ? `<span class="lib-tags"><span class="lib-credit">${esc(it.credit)}</span></span>` : ""}
        ${p ? `<span class="lib-bar"><span class="lib-fill" style="width:${(p.got / Math.max(1, p.total)) * 100}%"></span></span>` : ""}
      </button>
      ${side}
    </li>`;
  }

  /** A download progressed: update its row's text and bar in place. */
  private updateRow(id: string): void {
    const it = this.lib.item(id);
    const row = document.querySelector<HTMLElement>(
      `#l-items [data-lib="${CSS.escape(id)}"]`,
    );
    const p = this.lib.progress.get(id);
    if (!it || !row || !p) return;
    const state = row.querySelector(".lib-state");
    if (state) state.textContent = this.libState(it);
    const bar = row.querySelector<HTMLElement>(".lib-fill");
    if (bar) bar.style.width = `${(p.got / Math.max(1, p.total)) * 100}%`;
  }

  /** Downloads the item if it isn't on the device yet, then opens it in the player. */
  private async tapLib(id: string): Promise<void> {
    const it = this.lib.item(id);
    if (!it || this.lib.progress.has(id)) return;
    await this.lib.ready;
    if (!this.lib.downloaded.has(id)) {
      try {
        if (!(await this.lib.download(it))) return;
      } catch (e) {
        toast(
          e instanceof LibraryError
            ? e.message
            : "This device couldn't keep the download. Free some space and try again.",
        );
        return;
      }
      // The user may have moved on while it downloaded.
      if (!this.visible() || this.open) return;
    }
    let got: Awaited<ReturnType<Library["open"]>>;
    try {
      got = await this.lib.open(it);
    } catch {
      toast("This device couldn't read the download. Try again.");
      return;
    }
    // The user may have opened something else, or left Listen, meanwhile.
    if (!this.visible() || this.open) return;
    if (!got) {
      toast(
        "The download isn't on this device any more. Tap it to download again.",
      );
      return;
    }
    this.showPlayer(it, got.lines);
    this.url = URL.createObjectURL(got.blob);
    this.vid.src = this.url;
  }

  private confirmRemove(id: string): void {
    const it = this.lib.item(id);
    if (!it) return;
    const body = openSheet(
      `<h2>Remove the download?</h2>
      <p>This frees ${esc(fmtBytes(it.bytes))} on this device. “${esc(it.title)}” stays in the Library, so you can download it again.</p>
      <div class="sheet-actions"><span class="spacer"></span><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary danger-fill" id="x-ok">Remove</button></div>`,
      "Remove download",
    );
    $("#x-ok", body).addEventListener("click", async () => {
      await this.lib.remove(id);
      closeSheet();
    });
  }

  // ---------- player ----------

  private showPlayer(item: LibItem, lines: Line[]): void {
    this.open = { item, lines };
    this.shown.clear();
    this.lineIdx = -1;
    this.wordKey = null;
    this.holdUntil = 0;
    $("#l-lib").hidden = true;
    $("#l-player").hidden = false;
    $("#l-title").textContent = item.title;
    const info = $("#l-info");
    info.hidden = !item.credit;
    info.innerHTML = `<span class="lib-credit">${esc(item.credit)}</span>`;
    $("#l-fname").textContent =
      `${fmtDate(item.date)} · ${fmtDur(item.durationSec)}`;
    $("#l-cur").textContent = fmt(0);
    $("#l-dur").textContent = fmt(item.durationSec);
    $<HTMLInputElement>("#l-seek").value = "0";
    this.renderTrans();
    this.renderStage();
    this.playIcon();
    window.scrollTo({ top: 0 });
  }

  private closePlayer(): void {
    this.vid.pause();
    this.vid.removeAttribute("src");
    this.vid.load();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    this.open = null;
    $("#l-player").hidden = true;
    $("#l-lib").hidden = false;
  }

  /** Leaving the tab pauses playback. */
  leave(): void {
    if (!this.vid.paused) this.vid.pause();
  }

  private get lines(): Line[] {
    return this.open?.lines ?? [];
  }

  private wordsHTML(i: number): string {
    return this.lines[i].words
      .map((wd, j) => {
        const k = `${i}:${j}`;
        const on = this.shown.has(k);
        const cls = `w${wd.fr ? " fr" : ""}${on ? " tr" : ""}${k === this.wordKey ? " now" : ""}`;
        return `<span class="${cls}" data-k="${k}" tabindex="0" role="button" lang="${on ? "en" : wd.fr ? "fr" : "mfe"}">${esc(on ? wd.en : wd.w)}</span>`;
      })
      .join(" ");
  }

  private renderTrans(): void {
    $("#l-trans").innerHTML = this.lines
      .map(
        (
          l,
          i,
        ) => `<li class="line${i === this.lineIdx ? " on" : ""}" data-i="${i}">
          <button type="button" class="ts" data-seek="${i}">${fmt(l.t0)}</button>
          <p lang="mfe">${this.wordsHTML(i)}</p>
        </li>`,
      )
      .join("");
  }

  private renderStage(): void {
    const st = $("#l-stage");
    st.innerHTML =
      this.lineIdx >= 0
        ? `<p lang="mfe">${this.wordsHTML(this.lineIdx)}</p>`
        : `<span class="off">${this.lines.length ? "…" : "This recording has no transcript."}</span>`;
  }

  /** Marks (or unmarks) a word as being said, in the stage and the transcript. */
  private markWord(k: string | null, on: boolean): void {
    if (!k) return;
    for (const el of $$(`.w[data-k="${k}"]`, this.root))
      el.classList.toggle("now", on);
  }

  private markTrans(): void {
    for (const e of $$("#l-trans .line.on")) e.classList.remove("on");
    if (this.lineIdx < 0) return;
    const el = document.querySelector<HTMLElement>(
      `#l-trans .line[data-i="${this.lineIdx}"]`,
    );
    if (!el) return;
    el.classList.add("on");
    // The user is reading elsewhere in the transcript: don't pull it away.
    if (Date.now() < this.holdUntil) return;
    const box = $("#l-trans");
    const top = el.offsetTop - box.offsetTop;
    if (
      top < box.scrollTop ||
      top + el.offsetHeight > box.scrollTop + box.clientHeight
    )
      box.scrollTo({
        top: Math.max(0, top - box.clientHeight / 3),
        behavior: "smooth",
      });
  }

  private tick(): void {
    if (!this.open) return;
    const ct = this.vid.currentTime;
    const d = this.vid.duration;
    if (Number.isFinite(d) && d > 0)
      $<HTMLInputElement>("#l-seek").value = String(
        Math.round((ct / d) * 1000),
      );
    $("#l-cur").textContent = fmt(ct);
    const i = findLine(this.lines, ct);
    const j = i >= 0 ? findWord(this.lines[i].words, ct) : -1;
    const k = j >= 0 ? `${i}:${j}` : null;
    if (k !== this.wordKey) {
      this.markWord(this.wordKey, false);
      this.wordKey = k;
      this.markWord(k, true);
    }
    if (i !== this.lineIdx) {
      this.lineIdx = i;
      this.renderStage();
      this.markTrans();
    }
  }

  private loop = (): void => {
    this.tick();
    if (!this.vid.paused) this.raf = requestAnimationFrame(this.loop);
  };

  private seekTo(t: number): void {
    this.vid.currentTime = Math.max(0, t);
    this.holdUntil = 0;
    this.tick();
  }

  private playIcon(): void {
    const b = $("#l-play");
    b.innerHTML = this.vid.paused ? ICON.play : ICON.pause;
    b.setAttribute("aria-label", this.vid.paused ? "Play" : "Pause");
  }

  private togglePlay(): void {
    if (!this.url) return;
    if (this.vid.paused) this.vid.play().catch(() => {});
    else this.vid.pause();
  }

  /** Back to the start of this sentence, or to the one before when it has only just started. */
  private prevLine(): void {
    const L = this.lines;
    const ct = this.vid.currentTime;
    let i = findPrev(L, ct);
    if (i < 0) {
      this.seekTo(0);
      return;
    }
    if (ct - L[i].t0 < 1.2 && i > 0) i--;
    this.seekTo(L[i].t0);
  }

  private nextLine(): void {
    const ct = this.vid.currentTime;
    const next = this.lines.find((l) => l.t0 > ct + 0.05);
    if (next) this.seekTo(next.t0);
  }

  // ---------- words ----------

  /** Swaps a word for its English meaning, or back. */
  private toggleWord(k: string): void {
    const [i, j] = k.split(":").map(Number);
    const wd = this.lines[i]?.words[j];
    if (!wd) return;
    const on = !this.shown.delete(k);
    if (on) this.shown.add(k);
    for (const el of $$(`.w[data-k="${k}"]`, this.root)) {
      el.classList.toggle("tr", on);
      el.lang = on ? "en" : wd.fr ? "fr" : "mfe";
      el.textContent = on ? wd.en : wd.w;
    }
  }

  // ---------- events ----------

  private bind(): void {
    const v = this.vid;
    $("#l-items").addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      const id = t.closest<HTMLElement>("[data-lib]")?.dataset.lib;
      if (!id) return;
      if (t.closest("[data-lrm]")) this.confirmRemove(id);
      else if (t.closest("[data-lcancel]")) this.lib.cancel(id);
      else if (t.closest("[data-lopen]")) void this.tapLib(id);
    });
    $("#l-filter").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-src]");
      if (!b) return;
      this.src = b.dataset.src as Source | "all";
      this.renderLibrary();
    });
    $("#l-back").addEventListener("click", () => {
      this.closePlayer();
      this.renderLibrary();
    });
    v.addEventListener("play", () => {
      this.playIcon();
      cancelAnimationFrame(this.raf);
      this.loop();
    });
    v.addEventListener("pause", () => {
      this.playIcon();
      this.tick();
    });
    v.addEventListener("timeupdate", () => {
      if (v.paused) this.tick();
    });
    v.addEventListener("loadedmetadata", () => {
      $("#l-dur").textContent = fmt(v.duration);
      this.tick();
    });
    v.addEventListener("error", () => {
      if (this.open && v.getAttribute("src"))
        toast("This download can't play. Remove it and download it again.");
    });
    $("#l-play").addEventListener("click", () => this.togglePlay());
    $("#l-prev").addEventListener("click", () => this.prevLine());
    $("#l-next").addEventListener("click", () => this.nextLine());
    $("#l-seek").addEventListener("input", (e) => {
      if (Number.isFinite(v.duration))
        this.seekTo(
          (Number((e.target as HTMLInputElement).value) / 1000) * v.duration,
        );
    });
    const trans = $("#l-trans");
    trans.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-seek]");
      const l = b && this.lines[Number(b.dataset.seek)];
      if (l) this.seekTo(l.t0);
    });
    // Scrolling the transcript by hand pauses its following playback for a moment.
    const hold = () => {
      this.holdUntil = Date.now() + HOLD_MS;
    };
    for (const t of ["wheel", "touchmove"])
      trans.addEventListener(t, hold, { passive: true });
    this.root.addEventListener("click", (e) => {
      const w = (e.target as HTMLElement).closest<HTMLElement>(".w");
      if (w?.dataset.k) this.toggleWord(w.dataset.k);
    });
    document.addEventListener("keydown", (e) => {
      const t = e.target as HTMLElement;
      if ((e.key === "Enter" || e.key === " ") && t.classList?.contains("w")) {
        e.preventDefault();
        this.toggleWord(t.dataset.k ?? "");
        return;
      }
      if (!this.visible() || !this.open || typing(e) || e.metaKey || e.ctrlKey)
        return;
      if (e.key === " ") {
        if (document.activeElement?.matches("button")) return;
        e.preventDefault();
        this.togglePlay();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        this.prevLine();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        this.nextLine();
      }
    });
  }
}

import type { App } from "../app";
import { ICON } from "../icons";
import { deleteMedia, getMedia, mediaIds, putMedia } from "../media";
import {
  findLine,
  findPrev,
  fmt,
  fmtP,
  isSynced,
  type Line,
  lineEnd,
  parseSubs,
  parseT,
  splitText,
  toSrt,
} from "../subs";
import { esc, norm, type Token, tokenize } from "../text";
import { $, $$, closeSheet, openSheet, toast, typing } from "../ui";
import { editCard } from "./editor";

/** A `clips` record: a recording's transcript and timings (the media file stays on the device). */
interface Clip {
  title: string;
  lines: Line[];
  created: number;
  fname?: string;
}

const SPEEDS = [0.5, 0.65, 0.8, 0.9, 1];

/** The Listen tab: a recordings library and the subtitle player. */
export class ListenView {
  private root = $("#v-listen");
  private vid!: HTMLVideoElement;
  private urls = new Map<string, string>();
  private clip: Clip | null = null;
  private clipId: string | null = null;
  private lineIdx = -1;
  private shown = new Set<string>();
  private syncI = -1;
  private stopAt: number | null = null;
  private raf = 0;
  private seeking = false;
  private toks = new Map<number, Token[]>();
  private stageW: { el: HTMLElement; f: number }[] = [];
  private bar: { w: string; k: string } | null = null;

  constructor(
    private app: App,
    private visible: () => boolean,
    private cardsChanged: () => void,
  ) {
    this.root.innerHTML = `
      <div id="l-lib">
        <header class="page-head">
          <h1>Listen</h1>
          <button type="button" class="btn primary small" id="l-add">${ICON.plus}<span>Add recording</span></button>
        </header>
        <ul class="clip-list" id="l-list"></ul>
        <div class="guide" id="l-empty">
          <h2>Bring in native speakers</h2>
          <p>The player works with any audio or video file of Mauritian speech, plus its Kreol transcript.</p>
          <ol>
            <li><b>Get a recording.</b> An italki tutor reading a short dialogue (ask for the transcript too), voice notes from Mauritian friends, or clips already on your phone.</li>
            <li><b>Add the transcript.</b> Import an .srt or .vtt subtitle file, or paste the text one sentence per line.</li>
            <li><b>Sync it.</b> If the text has no timings, play the recording and tap <b>Mark</b> as each line starts. It takes about as long as the clip.</li>
          </ol>
          <p class="muted">Then tap any word in the subtitles to see its English meaning. Tap it again to switch back.</p>
        </div>
      </div>
      <div id="l-player" hidden>
        <header class="page-head player-head">
          <button type="button" class="back" id="l-back">${ICON.chevronLeft}<span>Recordings</span></button>
          <h1 id="l-title"></h1>
        </header>
        <div class="media" id="l-media">
          <video id="l-vid" playsinline preload="metadata"></video>
          <div class="audio-art">${ICON.wave}<span id="l-fname"></span></div>
        </div>
        <div class="notice" id="l-reattach" hidden>
          <p><b>The media file isn't on this device.</b> The transcript is saved. Choose the same file again to play it.</p>
          <label class="btn small file-btn">${ICON.file}<span>Choose file</span><input type="file" id="l-refile" accept="audio/*,video/*"></label>
        </div>
        <div class="stage" id="l-stage" aria-live="polite"></div>
        <div class="seek">
          <span id="l-cur">0:00</span>
          <input type="range" id="l-seek" min="0" max="1000" value="0" aria-label="Position">
          <span id="l-dur">0:00</span>
        </div>
        <div class="transport">
          <button type="button" class="icon-btn" id="l-b5" aria-label="Back 5 seconds">${ICON.back5}</button>
          <button type="button" class="icon-btn" id="l-prev" aria-label="Previous line">${ICON.prev}</button>
          <button type="button" class="play" id="l-play" aria-label="Play"></button>
          <button type="button" class="icon-btn" id="l-next" aria-label="Next line">${ICON.next}</button>
          <button type="button" class="icon-btn" id="l-f5" aria-label="Forward 5 seconds">${ICON.fwd5}</button>
        </div>
        <div class="chips" role="group" aria-label="Playback options">
          <button type="button" class="chip" data-tg="cc" aria-pressed="true">Subtitles</button>
          <button type="button" class="chip" data-tg="kara" aria-pressed="true">Word follow</button>
          <button type="button" class="chip" data-tg="loop" aria-pressed="false">Loop line</button>
          <button type="button" class="chip" data-tg="pauseEach" aria-pressed="false">Pause each line</button>
          <label class="chip select-chip"><span class="sr">Speed</span><select id="l-speed">${SPEEDS.map((s) => `<option value="${s}">${s}×</option>`).join("")}</select></label>
        </div>
        <div class="sync-panel" id="l-sync" hidden></div>
        <div class="transcript-head">
          <h2>Transcript</h2>
          <button type="button" class="btn small" id="l-bsync">Sync timing</button>
          <button type="button" class="btn small" id="l-bedit">Edit lines</button>
          <button type="button" class="btn small" id="l-bsrt">Copy as SRT</button>
        </div>
        <ol class="transcript" id="l-trans"></ol>
      </div>`;
    this.vid = $<HTMLVideoElement>("#l-vid");
    this.bind();
  }

  // ---------- library ----------

  show(): void {
    if (!this.clip) this.renderLib();
  }

  /** Synced data changed (another device): refresh the library or the open transcript. */
  refresh(): void {
    if (!this.clip) {
      if (this.visible()) this.renderLib();
      return;
    }
    if (!this.clipId) return;
    const fresh = this.app.store.get<Clip>("clips", this.clipId);
    if (!fresh) {
      this.closePlayer();
      if (this.visible()) this.renderLib();
    } else if (this.syncI < 0) {
      // The lines may have changed under us: drop line and word state, then re-find the line.
      this.clip = structuredClone(fresh);
      this.toks.clear();
      this.shown.clear();
      this.hideBar();
      this.stopAt = null;
      this.lineIdx = -2;
      this.renderTrans();
      this.tick();
    }
  }

  private clips(): [string, Clip][] {
    return Object.entries(this.app.store.all<Clip>("clips")).sort(
      (a, b) => (b[1].created || 0) - (a[1].created || 0),
    );
  }

  private async renderLib(): Promise<void> {
    const cs = this.clips();
    const stored = new Set(await mediaIds());
    // Drop media whose transcript was deleted, here or on another device.
    for (const id of stored)
      if (!this.app.store.get("clips", id)) void deleteMedia(id);
    $("#l-empty").hidden = cs.length > 0;
    $("#l-list").innerHTML = cs
      .map(
        ([id, c]) => `<li class="clip-row" data-id="${esc(id)}">
          <button type="button" class="row-main" data-open>
            <span class="clip-title">${esc(c.title)}</span>
            <span class="clip-meta">${c.lines.length} lines · ${isSynced(c.lines) ? "synced" : "not synced yet"}${stored.has(id) || this.urls.has(id) ? "" : " · file not on this device"}</span>
          </button>
          <button type="button" class="icon-btn" data-del aria-label="Delete ${esc(c.title)}">${ICON.trash}</button>
        </li>`,
      )
      .join("");
  }

  private addDialog(): void {
    const body = openSheet(
      `<h2>Add a recording</h2>
      <div class="fields">
        <label class="field"><span>Audio or video file</span><input type="file" id="a-file" accept="audio/*,video/*"></label>
        <label class="field"><span>Title</span><input id="a-title" placeholder="e.g. Market dialogue with my tutor" autocomplete="off"></label>
        <label class="field"><span>Subtitles (.srt or .vtt), optional</span><input type="file" id="a-subs" accept=".srt,.vtt,.txt,text/*"></label>
        <label class="field"><span>…or paste the Kreol transcript, one sentence per line</span><textarea id="a-text" rows="6" lang="mfe" placeholder="Bonzour, ki manyer?&#10;Mo bien, mersi. Ek twa?"></textarea></label>
      </div>
      <p class="form-error" id="a-err" hidden></p>
      <div class="sheet-actions"><span class="spacer"></span><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" id="a-save">Add</button></div>`,
      "Add a recording",
    );
    $("#a-save", body).addEventListener("click", async () => {
      const f = $<HTMLInputElement>("#a-file", body).files?.[0];
      const sf = $<HTMLInputElement>("#a-subs", body).files?.[0];
      const tx = $<HTMLTextAreaElement>("#a-text", body).value.trim();
      const err = (m: string) => {
        const el = $("#a-err", body);
        el.textContent = m;
        el.hidden = false;
      };
      if (!f) return err("Choose an audio or video file first.");
      let lines: Line[] = [];
      try {
        if (sf) lines = parseSubs(await sf.text());
        else if (tx) lines = splitText(tx);
      } catch {
        /* unreadable file: handled below */
      }
      if (!lines.length)
        return err("Add a subtitle file or paste the transcript.");
      const id = `c${Date.now().toString(36)}`;
      const clip: Clip = {
        title:
          $<HTMLInputElement>("#a-title", body).value.trim() ||
          f.name.replace(/\.[^.]+$/, ""),
        lines,
        created: Date.now(),
        fname: f.name,
      };
      this.urls.set(id, URL.createObjectURL(f));
      this.app.store.put("clips", id, clip);
      closeSheet();
      this.openClip(id);
      void this.storeMedia(id, f);
    });
  }

  private async storeMedia(id: string, f: File): Promise<void> {
    try {
      await putMedia(id, f);
    } catch {
      toast(
        "The transcript is saved, but this device couldn't keep the file. Choose it again next time.",
      );
    }
  }

  private confirmDelete(id: string): void {
    const c = this.app.store.get<Clip>("clips", id);
    if (!c) return;
    const body = openSheet(
      `<h2>Delete “${esc(c.title)}”?</h2>
      <p>This removes the transcript and the media file stored on this device. It can't be undone.</p>
      <div class="sheet-actions"><span class="spacer"></span><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary danger-fill" id="x-ok">Delete</button></div>`,
      "Delete recording",
    );
    $("#x-ok", body).addEventListener("click", async () => {
      this.app.store.del("clips", id);
      const u = this.urls.get(id);
      if (u) URL.revokeObjectURL(u);
      this.urls.delete(id);
      await deleteMedia(id);
      closeSheet();
      void this.renderLib();
    });
  }

  // ---------- player ----------

  private async openClip(id: string): Promise<void> {
    const c = this.app.store.get<Clip>("clips", id);
    if (!c) return;
    this.clip = structuredClone(c);
    this.clipId = id;
    this.toks.clear();
    this.shown.clear();
    this.lineIdx = -1;
    this.syncI = -1;
    this.stopAt = null;
    this.hideBar();
    $("#l-lib").hidden = true;
    $("#l-player").hidden = false;
    $("#l-title").textContent = c.title;
    $("#l-fname").textContent = c.fname || "Audio";
    $("#l-sync").hidden = true;
    const s = this.app.settings();
    $<HTMLSelectElement>("#l-speed").value = String(s.speed);
    this.setToggles();
    this.renderTrans();
    this.renderStage();
    this.playIcon();
    window.scrollTo({ top: 0 });
    if (!isSynced(c.lines))
      toast(
        "This transcript has no timings yet. Tap “Sync timing” to set them.",
      );
    let url = this.urls.get(id);
    if (!url) {
      const blob = await getMedia(id);
      if (blob && this.clipId === id) {
        url = URL.createObjectURL(blob);
        this.urls.set(id, url);
      }
    }
    if (this.clipId !== id) return;
    $("#l-reattach").hidden = !!url;
    $("#l-media").hidden = !url;
    $("#l-media").classList.add("is-audio");
    if (url) this.vid.src = url;
    else this.vid.removeAttribute("src");
    this.vid.playbackRate = s.speed;
  }

  private closePlayer(): void {
    this.vid.pause();
    this.clip = null;
    this.clipId = null;
    this.hideBar();
    $("#l-player").hidden = true;
    $("#l-lib").hidden = false;
  }

  /** Leaving the tab pauses playback and hides the word bar. */
  leave(): void {
    if (!this.vid.paused) this.vid.pause();
    this.hideBar();
  }

  private saveClip(): void {
    if (!this.clip || !this.clipId) return;
    this.toks.clear();
    this.app.store.put("clips", this.clipId, this.clip);
  }

  private get lines(): Line[] {
    return this.clip?.lines ?? [];
  }

  private dur(): number {
    return this.vid.duration;
  }

  private end(i: number): number {
    return lineEnd(this.lines, i, this.dur());
  }

  private tokOf(i: number): Token[] {
    let t = this.toks.get(i);
    if (!t) {
      t = tokenize(this.lines[i].text);
      this.toks.set(i, t);
    }
    return t;
  }

  private wordsHTML(i: number): string {
    return this.tokOf(i)
      .map((t, wi) => {
        if (!t.w) return esc(t.t);
        const k = `${i}:${wi}`;
        const on = this.shown.has(k);
        return `<span class="w${on ? " tr" : ""}" data-k="${k}" tabindex="0" role="button" lang="${on ? "en" : "mfe"}">${esc(on ? this.wordShown(t.t) : t.t)}</span>`;
      })
      .join("");
  }

  /** Decode the clips of a line's words, so the word bar's speaker sounds at once. */
  private prefetchWords(i: number): void {
    const urls = [];
    for (const t of this.tokOf(i)) {
      const u = t.w ? this.app.wordClip(t.t) : null;
      if (u) urls.push(u);
    }
    this.app.player.prefetch(urls);
  }

  private wordShown(w: string): string {
    return this.app.glossary.meaning(w) || "?";
  }

  private renderTrans(): void {
    $("#l-trans").innerHTML = this.lines
      .map(
        (
          l,
          i,
        ) => `<li class="line${i === this.lineIdx ? " on" : ""}" data-i="${i}">
          <button type="button" class="ts" data-seek="${i}"${l.t0 == null ? " disabled" : ""}>${l.t0 == null ? "–:––" : fmt(l.t0)}</button>
          <p lang="mfe">${this.wordsHTML(i)}</p>
        </li>`,
      )
      .join("");
  }

  private renderStage(): void {
    if (!this.clip) return;
    const st = $("#l-stage");
    const s = this.app.settings();
    st.classList.toggle("kara", s.kara && this.lineIdx >= 0);
    if (!s.cc) {
      st.innerHTML =
        '<span class="off">Subtitles are off. The transcript below still works.</span>';
      this.stageW = [];
      return;
    }
    if (this.lineIdx < 0) {
      st.innerHTML = `<span class="off">${this.lines.some((l) => l.t0 != null) ? "…" : "Not synced yet. Tap “Sync timing” and mark each line as you hear it."}</span>`;
      this.stageW = [];
      return;
    }
    st.innerHTML = `<p lang="mfe">${this.wordsHTML(this.lineIdx)}</p>`;
    const els = $$(".w", st);
    const ts = this.tokOf(this.lineIdx).filter((t) => t.w);
    const tot = ts.reduce((a, t) => a + t.t.length + 1, 0);
    let c = 0;
    this.stageW = els.map((el, j) => {
      const f = c / tot;
      c += (ts[j]?.t.length ?? 0) + 1;
      return { el, f };
    });
  }

  private hiWords(ct: number): void {
    if (this.lineIdx < 0 || !this.stageW.length || !this.app.settings().kara)
      return;
    const t0 = this.lines[this.lineIdx].t0 ?? 0;
    const e = this.end(this.lineIdx);
    const f = Math.min(1, (ct - t0) / Math.max(0.3, (e - t0) * 0.88));
    let now = -1;
    this.stageW.forEach((w, j) => {
      if (w.f <= f) now = j;
    });
    this.stageW.forEach((w, j) => {
      w.el.classList.toggle("said", j < now);
      w.el.classList.toggle("now", j === now);
    });
  }

  private markTrans(): void {
    for (const e of $$("#l-trans .line.on")) e.classList.remove("on");
    if (this.lineIdx < 0) return;
    const el = document.querySelector<HTMLElement>(
      `#l-trans .line[data-i="${this.lineIdx}"]`,
    );
    if (!el) return;
    el.classList.add("on");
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
    if (!this.clip) return;
    const ct = this.vid.currentTime;
    const s = this.app.settings();
    if (Number.isFinite(this.dur()) && this.dur() > 0)
      $<HTMLInputElement>("#l-seek").value = String(
        Math.round((ct / this.dur()) * 1000),
      );
    $("#l-cur").textContent = fmt(ct);
    const i = findLine(this.lines, ct, this.dur());
    if (i !== this.lineIdx) {
      const prev = this.lineIdx;
      if (
        s.loop &&
        prev >= 0 &&
        !this.vid.paused &&
        this.syncI < 0 &&
        !this.seeking
      ) {
        this.vid.currentTime = this.lines[prev].t0 ?? 0;
        return;
      }
      this.lineIdx = i;
      if (i >= 0) {
        this.stopAt = this.end(i);
        this.prefetchWords(i);
      }
      this.renderStage();
      this.markTrans();
    }
    if (
      s.pauseEach &&
      !s.loop &&
      this.syncI < 0 &&
      this.stopAt != null &&
      !this.vid.paused &&
      ct >= this.stopAt - 0.06
    ) {
      this.vid.pause();
      this.stopAt = null;
    }
    if (
      s.loop &&
      this.lineIdx >= 0 &&
      !this.vid.paused &&
      this.syncI < 0 &&
      ct >= this.end(this.lineIdx) - 0.05
    )
      this.vid.currentTime = this.lines[this.lineIdx].t0 ?? 0;
    this.hiWords(ct);
    this.seeking = false;
  }

  private loop = (): void => {
    this.tick();
    if (!this.vid.paused) this.raf = requestAnimationFrame(this.loop);
  };

  private seekTo(t: number): void {
    this.seeking = true;
    this.vid.currentTime = Math.max(0, t);
    this.stopAt = null;
    this.tick();
  }

  private playIcon(): void {
    const b = $("#l-play");
    b.innerHTML = this.vid.paused ? ICON.play : ICON.pause;
    b.setAttribute("aria-label", this.vid.paused ? "Play" : "Pause");
  }

  private hasMedia(): boolean {
    if (this.vid.getAttribute("src")) return true;
    toast("Choose the media file first.");
    return false;
  }

  private togglePlay(): void {
    if (!this.hasMedia()) return;
    if (this.vid.paused) this.vid.play().catch(() => {});
    else this.vid.pause();
  }

  private prevLine(): void {
    const ct = this.vid.currentTime;
    let i = this.lineIdx >= 0 ? this.lineIdx : findPrev(this.lines, ct);
    if (i < 0) {
      this.seekTo(0);
      return;
    }
    if (ct - (this.lines[i].t0 ?? 0) < 1.2) {
      let j = i - 1;
      while (j >= 0 && this.lines[j].t0 == null) j--;
      if (j >= 0) i = j;
    }
    this.seekTo(this.lines[i].t0 ?? 0);
  }

  private nextLine(): void {
    const ct = this.vid.currentTime;
    for (let i = 0; i < this.lines.length; i++) {
      const t = this.lines[i].t0;
      if (t != null && t > ct + 0.05 && i !== this.lineIdx) {
        this.seekTo(t);
        if (this.vid.paused && this.app.settings().pauseEach)
          this.vid.play().catch(() => {});
        return;
      }
    }
  }

  private setToggles(): void {
    const s = this.app.settings();
    for (const b of $$("[data-tg]", this.root)) {
      const key = b.dataset.tg as "cc" | "kara" | "loop" | "pauseEach";
      b.setAttribute("aria-pressed", String(s[key]));
    }
  }

  private toggle(key: "cc" | "kara" | "loop" | "pauseEach"): void {
    const v = !this.app.settings()[key];
    const p: Partial<Record<typeof key, boolean>> = { [key]: v };
    if (key === "loop" && v) p.pauseEach = false;
    if (key === "pauseEach" && v) {
      p.loop = false;
      this.stopAt = this.lineIdx >= 0 ? this.end(this.lineIdx) : null;
    }
    this.app.setSettings(p);
    this.setToggles();
    this.renderStage();
    this.hiWords(this.vid.currentTime);
  }

  // ---------- words ----------

  private wordAt(k: string): { i: number; w: string } {
    const [i, wi] = k.split(":").map(Number);
    return { i, w: this.tokOf(i)[wi].t };
  }

  private updWord(k: string): void {
    const { w } = this.wordAt(k);
    const on = this.shown.has(k);
    for (const el of $$(`.w[data-k="${k}"]`)) {
      el.classList.toggle("tr", on);
      el.lang = on ? "en" : "mfe";
      el.textContent = on ? this.wordShown(w) : w;
    }
    if (this.lineIdx >= 0) {
      this.renderStage();
      this.hiWords(this.vid.currentTime);
    }
  }

  private refreshNorm(n: string): void {
    for (const k of this.shown) {
      const { w } = this.wordAt(k);
      if (norm(w) === n)
        for (const el of $$(`.w[data-k="${k}"]`))
          el.textContent = this.wordShown(w);
    }
    if (this.lineIdx >= 0) {
      this.renderStage();
      this.hiWords(this.vid.currentTime);
    }
    if (this.bar && norm(this.bar.w) === n)
      this.showBar(this.bar.w, this.bar.k);
  }

  private toggleWord(k: string): void {
    if (!this.clip) return;
    if (this.shown.has(k)) {
      this.shown.delete(k);
      this.updWord(k);
      if (this.bar?.k === k) this.hideBar();
      return;
    }
    this.shown.add(k);
    this.updWord(k);
    this.showBar(this.wordAt(k).w, k);
  }

  private showBar(w: string, k: string): void {
    this.bar = { w, k };
    const m = this.app.glossary.meaning(w);
    const clip = this.app.wordClip(w);
    const el = $("#wordbar");
    el.innerHTML = `
      <p class="wb-text"><b lang="mfe">${esc(w)}</b><span class="wb-mean">${esc(m || "not in your glossary yet")}</span></p>
      <div class="wb-actions">
        ${clip ? `<button type="button" class="speaker small" data-bsay aria-label="Play ${esc(w)}">${ICON.speaker}</button>` : ""}
        <button type="button" class="btn small" data-bedit>${m ? "Edit" : "Add meaning"}</button>
        ${m ? `<button type="button" class="btn small" data-badd aria-label="+ Card">${ICON.plus}<span>Card</span></button>` : ""}
        <button type="button" class="icon-btn" data-bx aria-label="Close">${ICON.close}</button>
      </div>`;
    el.hidden = false;
  }

  private hideBar(): void {
    this.bar = null;
    const el = document.querySelector<HTMLElement>("#wordbar");
    if (el) el.hidden = true;
  }

  private editMeaning(): void {
    if (!this.bar) return;
    const w = this.bar.w;
    const el = $("#wordbar");
    el.innerHTML = `
      <p class="wb-text"><b lang="mfe">${esc(w)}</b></p>
      <div class="wb-edit">
        <input id="wb-in" value="${esc(this.app.glossary.meaning(w) || "")}" placeholder="English meaning" aria-label="Meaning of ${esc(w)}" autocomplete="off">
        <button type="button" class="btn primary small" data-bsave>Save</button>
        <button type="button" class="icon-btn" data-bx aria-label="Cancel">${ICON.close}</button>
      </div>`;
    const input = $<HTMLInputElement>("#wb-in");
    input.focus();
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") this.saveMeaning();
      if (ev.key === "Escape") this.bar && this.showBar(this.bar.w, this.bar.k);
    });
  }

  private saveMeaning(): void {
    if (!this.bar) return;
    const v = $<HTMLInputElement>("#wb-in").value.trim();
    const n = norm(this.bar.w);
    if (v) this.app.store.put("gloss", n, { w: n, en: v, src: "me" });
    else this.app.store.del("gloss", n);
    this.refreshNorm(n);
    this.showBar(this.bar.w, this.bar.k);
  }

  // ---------- sync timing ----------

  private renderSync(): void {
    const box = $("#l-sync");
    if (this.syncI < 0 || !this.clip) {
      box.hidden = true;
      return;
    }
    const L = this.lines;
    box.hidden = false;
    box.innerHTML = `
      <p class="sync-step">Line ${Math.min(this.syncI + 1, L.length)} of ${L.length}</p>
      <p class="muted">Play the recording and tap Mark the moment each line begins. Keyboard: M or Enter.</p>
      <p class="sync-next" lang="mfe">${esc(L[this.syncI]?.text ?? "")}</p>
      <button type="button" class="mark" id="sy-mark">Mark</button>
      <div class="sheet-actions">
        <button type="button" class="btn small" id="sy-undo"${this.syncI ? "" : " disabled"}>Undo</button>
        <span class="spacer"></span>
        <button type="button" class="btn small" id="sy-stop">Cancel</button>
        <button type="button" class="btn small primary" id="sy-fin">Finish here</button>
      </div>`;
  }

  private startSync(): void {
    if (!this.clip || !this.hasMedia()) return;
    this.vid.pause();
    for (const l of this.lines) {
      l.t0 = null;
      l.t1 = null;
    }
    this.syncI = 0;
    this.seekTo(0);
    this.renderTrans();
    this.renderStage();
    this.renderSync();
    $("#l-sync").scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  private mark(): void {
    if (this.syncI < 0 || !this.hasMedia()) return;
    if (this.vid.paused) this.vid.play().catch(() => {});
    const L = this.lines;
    const t = this.vid.currentTime;
    if (this.syncI > 0 && t <= (L[this.syncI - 1].t0 ?? 0)) return;
    L[this.syncI].t0 = t;
    L[this.syncI].t1 = null;
    this.syncI++;
    this.renderTrans();
    if (this.syncI >= L.length) this.finishSync();
    else this.renderSync();
  }

  private undoMark(): void {
    if (this.syncI <= 0) return;
    this.syncI--;
    const L = this.lines;
    L[this.syncI].t0 = null;
    this.seekTo(Math.max(0, this.syncI > 0 ? (L[this.syncI - 1].t0 ?? 0) : 0));
    this.renderTrans();
    this.renderSync();
  }

  private cancelSync(): void {
    if (!this.clipId) return;
    const c = this.app.store.get<Clip>("clips", this.clipId);
    if (c) this.clip = structuredClone(c);
    this.syncI = -1;
    this.vid.pause();
    this.toks.clear();
    this.renderSync();
    this.renderTrans();
    this.renderStage();
  }

  private finishSync(): void {
    this.syncI = -1;
    this.saveClip();
    this.renderSync();
    this.renderTrans();
    this.lineIdx = -2;
    this.tick();
    toast("Timings saved.");
  }

  // ---------- edit lines ----------

  private editLines(): void {
    if (!this.clip) return;
    const rows = this.lines.map((l) => ({ t: fmtP(l.t0), x: l.text }));
    const body = openSheet(
      `<h2>Edit lines</h2>
      <p class="muted">Times are start times (minutes:seconds). “Now” sets the current playback position.</p>
      <ol class="edit-lines" id="e-rows"></ol>
      <div class="sheet-actions"><button type="button" class="btn small" id="e-add">${ICON.plus}<span>Add line</span></button><span class="spacer"></span><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" id="e-save">Save</button></div>`,
      "Edit lines",
    );
    const draw = () => {
      $("#e-rows", body).innerHTML = rows
        .map(
          (r, i) => `<li class="edit-line" data-i="${i}">
            <div class="time-edit">
              <button type="button" class="icon-btn" data-n="-0.25" aria-label="Earlier">${ICON.minus}</button>
              <input class="et" value="${esc(r.t)}" aria-label="Start time" placeholder="m:ss.s">
              <button type="button" class="icon-btn" data-n="0.25" aria-label="Later">${ICON.plus}</button>
              <button type="button" class="btn small" data-now>Now</button>
              <button type="button" class="icon-btn" data-x aria-label="Delete line">${ICON.trash}</button>
            </div>
            <input class="ex" value="${esc(r.x)}" aria-label="Line text" lang="mfe">
          </li>`,
        )
        .join("");
    };
    const read = () => {
      for (const el of $$<HTMLElement>(".edit-line", body)) {
        const i = Number(el.dataset.i);
        rows[i].t = $<HTMLInputElement>(".et", el).value;
        rows[i].x = $<HTMLInputElement>(".ex", el).value;
      }
    };
    draw();
    $("#e-rows", body).addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("button");
      const el = b?.closest<HTMLElement>(".edit-line");
      if (!b || !el) return;
      const i = Number(el.dataset.i);
      read();
      if (b.dataset.n) {
        const t = parseT(rows[i].t);
        rows[i].t = fmtP(
          Math.max(0, (t ?? this.vid.currentTime) + Number(b.dataset.n)),
        );
      } else if (b.hasAttribute("data-now"))
        rows[i].t = fmtP(this.vid.currentTime);
      else if (b.hasAttribute("data-x")) rows.splice(i, 1);
      draw();
    });
    $("#e-add", body).addEventListener("click", () => {
      read();
      rows.push({ t: fmtP(this.vid.currentTime), x: "" });
      draw();
    });
    $("#e-save", body).addEventListener("click", () => {
      if (!this.clip) return;
      read();
      this.clip.lines = rows
        .filter((r) => r.x.trim())
        .map((r) => ({ t0: parseT(r.t), t1: null, text: r.x.trim() }))
        .sort((a, b) => (a.t0 ?? 1e9) - (b.t0 ?? 1e9));
      this.shown.clear();
      this.saveClip();
      closeSheet();
      this.lineIdx = -2;
      this.renderTrans();
      this.tick();
      this.hideBar();
    });
  }

  private async copySrt(): Promise<void> {
    const srt = toSrt(this.lines, this.dur());
    if (!srt) {
      toast("Sync the lines first.");
      return;
    }
    try {
      await navigator.clipboard.writeText(srt);
      toast("SRT copied. Paste it into a .srt file to keep a backup.");
    } catch {
      toast("Copy was blocked by the browser.");
    }
  }

  // ---------- events ----------

  private bind(): void {
    const v = this.vid;
    $("#l-add").addEventListener("click", () => this.addDialog());
    $("#l-list").addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      const row = t.closest<HTMLElement>("[data-id]");
      if (!row) return;
      const id = row.dataset.id ?? "";
      if (t.closest("[data-del]")) this.confirmDelete(id);
      else if (t.closest("[data-open]")) void this.openClip(id);
    });
    $("#l-back").addEventListener("click", () => {
      this.closePlayer();
      void this.renderLib();
    });
    $("#l-refile").addEventListener("change", (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (!f || !this.clipId) return;
      const u = URL.createObjectURL(f);
      this.urls.set(this.clipId, u);
      v.src = u;
      $("#l-reattach").hidden = true;
      $("#l-media").hidden = false;
      void this.storeMedia(this.clipId, f);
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
      $("#l-media").classList.toggle("is-audio", !v.videoWidth);
      v.playbackRate = this.app.settings().speed;
      this.tick();
    });
    v.addEventListener("error", () => {
      if (this.clipId && v.getAttribute("src")) $("#l-reattach").hidden = false;
    });
    $("#l-play").addEventListener("click", () => this.togglePlay());
    $("#l-b5").addEventListener("click", () => this.seekTo(v.currentTime - 5));
    $("#l-f5").addEventListener("click", () => this.seekTo(v.currentTime + 5));
    $("#l-prev").addEventListener("click", () => this.prevLine());
    $("#l-next").addEventListener("click", () => this.nextLine());
    $("#l-seek").addEventListener("input", (e) => {
      if (Number.isFinite(v.duration))
        this.seekTo(
          (Number((e.target as HTMLInputElement).value) / 1000) * v.duration,
        );
    });
    $("#l-speed").addEventListener("change", (e) => {
      const sp = Number((e.target as HTMLSelectElement).value);
      v.playbackRate = sp;
      this.app.setSettings({ speed: sp });
    });
    for (const b of $$("[data-tg]", this.root))
      b.addEventListener("click", () =>
        this.toggle(b.dataset.tg as "cc" | "kara" | "loop" | "pauseEach"),
      );
    $("#l-trans").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-seek]");
      if (b) this.seekTo(this.lines[Number(b.dataset.seek)].t0 ?? 0);
    });
    $("#l-bsync").addEventListener("click", () => this.startSync());
    $("#l-bedit").addEventListener("click", () => this.editLines());
    $("#l-bsrt").addEventListener("click", () => void this.copySrt());
    $("#l-sync").addEventListener("click", (e) => {
      const id = (e.target as HTMLElement).closest("button")?.id;
      if (id === "sy-mark") this.mark();
      else if (id === "sy-undo") this.undoMark();
      else if (id === "sy-stop") this.cancelSync();
      else if (id === "sy-fin") this.finishSync();
    });
    this.root.addEventListener("click", (e) => {
      const w = (e.target as HTMLElement).closest<HTMLElement>(".w");
      if (w?.dataset.k) this.toggleWord(w.dataset.k);
    });
    this.app.player.speakers($("#wordbar"), "[data-bsay]", () => {
      const u = this.bar && this.app.wordClip(this.bar.w);
      if (u) this.app.player.play(u);
    });
    $("#wordbar").addEventListener("click", (e) => {
      if (!this.bar) return;
      const t = e.target as HTMLElement;
      const w = this.bar.w;
      if (t.closest("[data-bx]")) {
        this.hideBar();
        return;
      }
      if (t.closest("[data-bsay]")) return;
      if (t.closest("[data-badd]")) {
        editCard(this.app, null, this.cardsChanged, {
          kr: norm(w),
          en: this.app.glossary.meaning(w) || "",
          group: "From listening",
        });
        return;
      }
      if (t.closest("[data-bedit]")) {
        this.editMeaning();
        return;
      }
      if (t.closest("[data-bsave]")) this.saveMeaning();
    });
    document.addEventListener("keydown", (e) => {
      if (
        (e.key === "Enter" || e.key === " ") &&
        (e.target as HTMLElement).classList?.contains("w")
      ) {
        e.preventDefault();
        this.toggleWord((e.target as HTMLElement).dataset.k ?? "");
        return;
      }
      if (!this.visible() || !this.clip || typing(e) || e.metaKey || e.ctrlKey)
        return;
      if (
        this.syncI >= 0 &&
        (e.key === "m" || e.key === "M" || e.key === "Enter")
      ) {
        e.preventDefault();
        this.mark();
        return;
      }
      if (e.key === " ") {
        if (document.activeElement?.matches("button,.w")) return;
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

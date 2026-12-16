import type { App } from "../app";
import type { Card } from "../deck";
import { ICON } from "../icons";
import {
  afterGrade,
  buildQueue,
  dur,
  GRADES,
  type Grade,
  type Srs,
  sched,
} from "../scheduler";
import { esc } from "../text";
import { $, toast, typing } from "../ui";

/** The Cards tab: one study session over the queue. */
export class CardsView {
  private queue: string[] = [];
  private cur: Card | null = null;
  private flipped = false;
  private graded = 0;
  /** Deck-wide counts for the session header, adjusted on each grade and recounted at idle. */
  private due = 0;
  private unseen = 0;
  private stale = true;
  private meterP = "";
  private root = $("#v-cards");
  /**
   * The next card, built at idle time into a hidden slot laid out at the current card's size,
   * so grading only swaps which slot shows.
   */
  private spare: { card: Card; dir: string; slot: HTMLElement } | null = null;
  private spareJob = 0;
  /** A pointerdown acted; the click it leads to must not act again. */
  private tapped = false;
  /** Autoplay owed by a pointerdown, played when the pointer lifts (a gesture iOS accepts). */
  private audioDue = false;
  /** The pointer whose pointerdown acted, until it lifts; `flip` if that press flipped the card. */
  private press: { id: number; flip: boolean } | null = null;
  /** The last grade's review, written just after the next paint (saving serializes them all). */
  private unsaved: { id: string; s: Srs; fresh: boolean } | null = null;

  constructor(
    private app: App,
    private visible: () => boolean,
  ) {
    this.root.innerHTML = `
      <h1 class="sr">Cards</h1>
      <header class="session" id="c-session">
        <p class="counts"><span><b id="c-left"></b> left</span><span><b id="c-due"></b> due</span><span><b id="c-new"></b> new</span></p>
        <label class="dir-pick"><span class="sr">Card direction</span>
          <span class="dir-now" id="c-dir-now" aria-hidden="true"></span>
          <select id="c-dir">
            <option value="kr">Kreol → English</option>
            <option value="en">English → Kreol</option>
          </select>
        </label>
      </header>
      <div class="meter" aria-hidden="true"><i id="c-meter"></i></div>
      <div class="stage-card" id="c-box"></div>`;
    this.root.addEventListener("pointerdown", (e) => this.onDown(e));
    this.root.addEventListener("click", (e) => this.onClick(e));
    this.app.player.speakers(this.root, "[data-say]", () => this.say());
    for (const t of ["pointerup", "pointercancel"])
      document.addEventListener(t, (e) => this.onUp(e as PointerEvent));
    this.root.addEventListener("change", (e) => {
      const t = e.target as HTMLSelectElement;
      if (t.id === "c-dir") {
        this.app.setSettings({ dir: t.value === "en" ? "en" : "kr" });
        this.render(true);
      }
    });
    document.addEventListener("keydown", (e) => this.onKey(e));
    document.addEventListener("visibilitychange", () => this.save());
  }

  /** Called when the tab is shown. */
  show(): void {
    if (!this.cur || this.stale) this.rebuild(true);
    else {
      this.count();
      this.renderSession();
    }
  }

  /** The deck or settings changed: rebuild unless a card is turned over (or when forced). */
  invalidate(force = false): void {
    this.dropSpare();
    if (this.flipped && !force) return;
    this.flipped = false;
    this.stale = true;
    if (this.visible()) this.rebuild();
  }

  private rebuild(autoplay = false): void {
    this.save();
    this.stale = false;
    this.queue = buildQueue(
      this.app.cards().map((c) => c.id),
      this.app.srsAll(),
      this.app.newLeft(),
      Date.now(),
    );
    this.count();
    this.render(autoplay);
  }

  private count(): void {
    this.save();
    const srs = this.app.srsAll();
    const now = Date.now();
    this.due = 0;
    this.unseen = 0;
    for (const c of this.app.cards()) {
      const s = srs[c.id];
      if (!s) this.unseen++;
      else if (s.due <= now) this.due++;
    }
  }

  /** Updates the session header in place: a grade changes only a few text nodes. */
  private renderSession(): void {
    const dir = this.app.settings().dir;
    setText("#c-left", String(this.queue.length));
    setText("#c-due", String(this.due));
    const newLeft = this.app.newLeft() - (this.unsaved?.fresh ? 1 : 0);
    setText("#c-new", String(Math.max(0, Math.min(this.unseen, newLeft))));
    setText("#c-dir-now", dir === "kr" ? "Kreol → English" : "English → Kreol");
    const pick = $<HTMLSelectElement>("#c-dir");
    if (pick.value !== dir) pick.value = dir;
    const total = this.graded + this.queue.length;
    const p = String(total ? this.graded / total : 0);
    if (p !== this.meterP) {
      this.meterP = p;
      $("#c-meter").style.setProperty("--p", p);
    }
  }

  private render(autoplay = false, deferAudio = false): void {
    this.renderSession();
    const box = $("#c-box");
    const spare = this.spare;
    this.spare = null;
    this.spareJob++;
    if (!this.queue.length) {
      this.save();
      this.cur = null;
      this.flipped = false;
      box.innerHTML = this.doneHTML();
      return;
    }
    const dir = this.app.settings().dir;
    const ready =
      spare && spare.card.id === this.queue[0] && spare.dir === dir
        ? spare
        : null;
    const cur = ready ? ready.card : this.app.card(this.queue[0]);
    if (!cur) {
      this.queue.shift();
      this.render(autoplay, deferAudio);
      return;
    }
    this.cur = cur;
    this.flipped = false;
    if (ready) {
      box.querySelector(".slot:not(.spare)")?.remove();
      $(".card", ready.slot).id = "fc";
      $(".grades", ready.slot).id = "grades";
      ready.slot.classList.remove("spare");
    } else {
      this.save();
      box.innerHTML = `<div class="slot">${this.cardHTML(cur)}</div>`;
    }
    this.buildSpareLater();
    if (autoplay && dir === "kr") this.autoplay(deferAudio);
  }

  private dropSpare(): void {
    this.spare?.slot.remove();
    this.spare = null;
    this.spareJob++;
  }

  /** At idle: recounts, decodes the clips of the next cards, and builds the next card's DOM. */
  private buildSpareLater(): void {
    const job = this.spareJob;
    const build = () => {
      if (job !== this.spareJob) return;
      this.count();
      this.renderSession();
      this.app.prefetchQueue(this.queue);
      const card = this.queue.length > 1 ? this.app.card(this.queue[1]) : null;
      if (!card) return;
      const slot = document.createElement("div");
      slot.className = "slot spare";
      slot.innerHTML = this.cardHTML(card, false);
      $("#c-box").append(slot);
      this.spare = { card, dir: this.app.settings().dir, slot };
    };
    if ("requestIdleCallback" in window)
      requestIdleCallback(build, { timeout: 300 });
    else setTimeout(build, 30);
  }

  /** A card and its grade buttons; the spare's get their ids when it's swapped in. */
  private cardHTML(c: Card, ids = true): string {
    const kr = this.app.settings().dir === "kr";
    const srs = this.app.srsAll()[c.id];
    const isNew = !srs;
    const now = Date.now();
    const speaker = this.speakerHTML(c);
    const krLine = `<p class="kr${c.kr.length > 12 ? " long" : ""}" lang="mfe">${esc(c.kr)}</p>`;
    const front = kr ? `${krLine}` : `<p class="prompt">${esc(c.en)}</p>`;
    const answer = kr
      ? `${c.ipa ? `<p class="ipa">/${esc(c.ipa)}/</p>` : ""}<p class="en">${esc(c.en)}</p>${c.note ? `<p class="note">${esc(c.note)}</p>` : ""}`
      : `${krLine}${c.ipa ? `<p class="ipa">/${esc(c.ipa)}/</p>` : ""}${c.note ? `<p class="note">${esc(c.note)}</p>` : ""}`;
    return `
      <article class="card"${ids ? ' id="fc"' : ""} tabindex="0" role="button" aria-label="Show the answer" data-dir="${kr ? "kr" : "en"}">
        <div class="card-top">
          <span class="tag">${esc(c.group)}${isNew ? '<span class="tag-new">New</span>' : ""}</span>
          <span class="card-speaker${kr ? "" : " later"}">${speaker}</span>
        </div>
        <div class="card-face">
          ${front}
          <div class="answer">${answer}</div>
        </div>
        <p class="hint">Tap to show the answer</p>
      </article>
      <div class="grades"${ids ? ' id="grades"' : ""}>
        ${GRADES.map((t, i) => {
          const s = sched(srs, (i + 1) as Grade, now);
          return `<button type="button" class="grade" data-g="${i + 1}"><span>${t}</span><small>${esc(dur(s.due - now))}</small></button>`;
        }).join("")}
      </div>`;
  }

  private speakerHTML(c: Card): string {
    return this.app.clip(c)
      ? `<button type="button" class="speaker" data-say aria-label="Play ${esc(c.kr)}">${ICON.speaker}</button>`
      : `<button type="button" class="speaker pending" data-say aria-disabled="true" aria-label="Audio pending">${ICON.speakerOff}<span>Audio pending</span></button>`;
  }

  private doneHTML(): string {
    const cards = this.app.cards();
    const srs = this.app.srsAll();
    let next = Infinity;
    let unseen = 0;
    let learned = 0;
    for (const c of cards) {
      const s = srs[c.id];
      if (!s) unseen++;
      else {
        next = Math.min(next, s.due);
        if (s.reps > 0) learned++;
      }
    }
    const nx = Number.isFinite(next)
      ? `Next review in ${esc(dur(Math.max(0, next - Date.now())))}.`
      : "";
    const left = unseen
      ? `${unseen.toLocaleString("en")} new cards are still waiting.`
      : "";
    return `
      <div class="done">
        <span class="done-mark">${ICON.check}</span>
        <h2>Bravo! All done for now</h2>
        <p>${nx} ${left}</p>
        <p class="learned">${learned.toLocaleString("en")} of ${cards.length.toLocaleString("en")} learned</p>
        ${unseen ? '<button type="button" class="btn primary" id="c-more">Learn 10 more new cards</button>' : ""}
      </div>`;
  }

  private flip(deferAudio = false): void {
    if (!this.cur) return;
    this.flipped = !this.flipped;
    const fc = $("#fc");
    fc.classList.toggle("flipped", this.flipped);
    fc.setAttribute(
      "aria-label",
      this.flipped ? "Hide the answer" : "Show the answer",
    );
    // The answer and the grade buttons are visibility: hidden until flipped, which also keeps
    // them out of the tab order and the accessibility tree: one class is the whole flip.
    if (this.flipped && fc.dataset.dir === "en") this.autoplay(deferAudio);
  }

  private grade(g: Grade, deferAudio = false): void {
    if (!this.cur || !this.flipped) return;
    this.save();
    const id = this.cur.id;
    const prev = this.app.store.get<Srs>("srs", id);
    const now = Date.now();
    const s = sched(prev, g, now);
    this.unsaved = { id, s, fresh: !prev };
    requestAnimationFrame(() => setTimeout(() => this.save(), 0));
    if (!prev) this.unseen--;
    else if (prev.due <= now) this.due--;
    if (s.due <= now) this.due++;
    this.queue = afterGrade(this.queue, s, now);
    this.graded++;
    this.render(true, deferAudio);
  }

  private save(): void {
    const u = this.unsaved;
    if (!u) return;
    this.unsaved = null;
    this.app.store.put("srs", u.id, u.s);
    if (u.fresh) this.app.setDayN(this.app.dayN() + 1);
  }

  private say(): void {
    if (!this.cur) return;
    if (!this.app.play(this.cur))
      toast("Audio for this card hasn't been generated yet.");
  }

  private autoplay(defer = false): void {
    this.audioDue = false;
    if (!this.cur || !this.app.settings().autoplay) return;
    if (defer) this.audioDue = true;
    else this.app.play(this.cur);
  }

  /** The card and the grade buttons act on pointerdown, so the result shows in that frame. */
  private onDown(e: PointerEvent): void {
    if (!e.isPrimary || e.button !== 0) return;
    this.tapped = false;
    this.audioDue = false;
    this.press = null;
    const t = (e.target as HTMLElement).closest<HTMLElement>("button,#fc");
    if (!t || t.matches("[data-say]")) return;
    if (t.id === "fc") this.flip(true);
    else if (t.dataset.g) this.grade(Number(t.dataset.g) as Grade, true);
    else return;
    this.tapped = true;
    this.press = { id: e.pointerId, flip: t.id === "fc" };
    // A grade removed the pressed button, and WebKit sends the lift to it, not the document.
    for (const type of ["pointerup", "pointercancel"])
      t.addEventListener(type, (u) => this.onUp(u as PointerEvent), {
        once: true,
      });
  }

  /** The acting pointer lifted: play the autoplay it owes. If the touch became a scroll, undo a flip and play nothing. */
  private onUp(e: PointerEvent): void {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    this.press = null;
    if (e.type === "pointercancel") {
      this.tapped = false;
      if (p.flip) this.flip(true);
      this.audioDue = false;
    } else if (this.audioDue) this.autoplay();
  }

  private onClick(e: MouseEvent): void {
    if (this.tapped) {
      this.tapped = false;
      return;
    }
    const t = (e.target as HTMLElement).closest<HTMLElement>("button,#fc");
    if (!t) return;
    // Speakers play through player.speakers.
    if (t.matches("[data-say]")) e.stopPropagation();
    else if (t.id === "fc") this.flip();
    else if (t.dataset.g) this.grade(Number(t.dataset.g) as Grade);
    else if (t.id === "c-more") {
      this.app.setDayN(this.app.dayN() - 10);
      this.rebuild(true);
    }
  }

  private onKey(e: KeyboardEvent): void {
    this.tapped = false;
    if (!this.visible() || typing(e) || e.metaKey || e.ctrlKey || e.altKey)
      return;
    if (e.key === " " || e.key === "Enter") {
      const a = document.activeElement;
      if (a?.matches("button,a,select")) return;
      e.preventDefault();
      this.flip();
    } else if (/^[1-4]$/.test(e.key)) this.grade(Number(e.key) as Grade);
    else if (e.key === "s" || e.key === "S") this.say();
  }
}

/** Sets an element's text only when it differs, so an unchanged count costs no DOM work. */
function setText(sel: string, text: string): void {
  const el = $(sel);
  if (el.textContent !== text) el.textContent = text;
}

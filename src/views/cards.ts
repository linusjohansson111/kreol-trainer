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
import { groupKey } from "./groups";
import { alignRuling } from "./ruling";

/** The Cards tab: one study session over the queue. */
export class CardsView {
  private queue: string[] = [];
  private cur: Card | null = null;
  private flipped = false;
  private graded = 0;
  private stale = true;
  private root = $("#v-cards");

  constructor(
    private app: App,
    private visible: () => boolean,
  ) {
    this.root.innerHTML = `
      <header class="session" id="c-session"></header>
      <div class="meter" aria-hidden="true"><i id="c-meter"></i></div>
      <div class="stage-card" id="c-box"></div>`;
    this.root.addEventListener("click", (e) => this.onClick(e));
    this.root.addEventListener("change", (e) => {
      const t = e.target as HTMLSelectElement;
      if (t.id === "c-dir") {
        this.app.setSettings({ dir: t.value === "en" ? "en" : "kr" });
        this.render(true);
      }
    });
    document.addEventListener("keydown", (e) => this.onKey(e));
    let t: ReturnType<typeof setTimeout> | undefined;
    addEventListener("resize", () => {
      clearTimeout(t);
      t = setTimeout(() => this.align(), 120);
    });
    void document.fonts?.ready.then(() => this.align());
  }

  /** Called when the tab is shown. */
  show(): void {
    if (!this.cur || this.stale) this.rebuild(true);
    else {
      this.renderSession();
      this.align();
    }
  }

  /** The deck or settings changed: rebuild unless a card is turned over (or when forced). */
  invalidate(force = false): void {
    if (this.flipped && !force) return;
    this.flipped = false;
    this.stale = true;
    if (this.visible()) this.rebuild();
  }

  private rebuild(autoplay = false): void {
    this.stale = false;
    this.queue = buildQueue(
      this.app.cards().map((c) => c.id),
      this.app.srsAll(),
      this.app.newLeft(),
      Date.now(),
    );
    this.render(autoplay);
  }

  private renderSession(): void {
    const cards = this.app.cards();
    const srs = this.app.srsAll();
    const now = Date.now();
    let due = 0;
    let unseen = 0;
    for (const c of cards) {
      const s = srs[c.id];
      if (!s) unseen++;
      else if (s.due <= now) due++;
    }
    const fresh = Math.min(unseen, this.app.newLeft());
    const dir = this.app.settings().dir;
    $("#c-session").innerHTML = `
      <p class="counts"><span><b>${this.queue.length}</b> left</span><span><b>${due}</b> due</span><span><b>${fresh}</b> new</span></p>
      <label class="dir-pick"><span class="sr">Card direction</span>
        <select id="c-dir">
          <option value="kr"${dir === "kr" ? " selected" : ""}>Kreol → English</option>
          <option value="en"${dir === "en" ? " selected" : ""}>English → Kreol</option>
        </select>
      </label>`;
    const total = this.graded + this.queue.length;
    $("#c-meter").style.setProperty(
      "--p",
      String(total ? this.graded / total : 0),
    );
  }

  private render(autoplay = false): void {
    this.renderSession();
    const box = $("#c-box");
    if (!this.queue.length) {
      this.cur = null;
      this.flipped = false;
      box.innerHTML = this.doneHTML();
      return;
    }
    const cur = this.app.card(this.queue[0]);
    if (!cur) {
      this.queue.shift();
      this.render(autoplay);
      return;
    }
    this.cur = cur;
    this.flipped = false;
    box.innerHTML = this.cardHTML(cur);
    this.align();
    if (autoplay && this.app.settings().dir === "kr") this.autoplay();
  }

  private cardHTML(c: Card): string {
    const kr = this.app.settings().dir === "kr";
    const srs = this.app.srsAll()[c.id];
    const isNew = !srs;
    const now = Date.now();
    const speaker = this.speakerHTML(c);
    const krLine = `<p class="kr" lang="mfe">${esc(c.kr)}</p>`;
    const front = kr ? `${krLine}` : `<p class="prompt">${esc(c.en)}</p>`;
    const answer = kr
      ? `${c.ipa ? `<p class="ipa">/${esc(c.ipa)}/</p>` : ""}<p class="en">${esc(c.en)}</p>${c.note ? `<p class="note">${esc(c.note)}</p>` : ""}`
      : `${krLine}${c.ipa ? `<p class="ipa">/${esc(c.ipa)}/</p>` : ""}${c.note ? `<p class="note">${esc(c.note)}</p>` : ""}`;
    return `
      <article class="card ruled" id="fc" tabindex="0" role="button" aria-label="Show the answer" data-dir="${kr ? "kr" : "en"}">
        <div class="card-top">
          <span class="tag"><i class="cover" data-g="${groupKey(c.group)}"></i>${esc(c.group)}${isNew ? " · new" : ""}</span>
          <span class="card-speaker${kr ? "" : " later"}">${speaker}</span>
        </div>
        <div class="card-face">
          ${front}
          <div class="answer" aria-hidden="true">${answer}</div>
        </div>
        <p class="hint">Tap to show the answer</p>
      </article>
      <div class="grades" id="grades" aria-hidden="true">
        ${GRADES.map((t, i) => {
          const s = sched(srs, (i + 1) as Grade, now);
          return `<button type="button" class="grade" data-g="${i + 1}" tabindex="-1"><span>${t}</span><small>${esc(dur(s.due - now))}</small></button>`;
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
      <div class="done margined">
        <h2>Bravo! All done for now</h2>
        <p>${nx} ${left}</p>
        <p class="learned">${learned.toLocaleString("en")} of ${cards.length.toLocaleString("en")} learned</p>
        ${unseen ? '<button type="button" class="btn primary" id="c-more">Learn 10 more new cards</button>' : ""}
      </div>`;
  }

  /** Puts the card's lines of text onto the ruling. */
  align(): void {
    const fc = document.querySelector<HTMLElement>("#fc");
    if (!fc) return;
    alignRuling(
      fc,
      fc.querySelector<HTMLElement>(".card-face > .kr, .card-face > .prompt"),
      fc.querySelectorAll<HTMLElement>(".answer > *"),
    );
  }

  private flip(): void {
    if (!this.cur) return;
    this.flipped = !this.flipped;
    const fc = $("#fc");
    fc.classList.toggle("flipped", this.flipped);
    fc.setAttribute(
      "aria-label",
      this.flipped ? "Hide the answer" : "Show the answer",
    );
    $(".answer", fc).setAttribute("aria-hidden", String(!this.flipped));
    const grades = $("#grades");
    grades.classList.toggle("on", this.flipped);
    grades.setAttribute("aria-hidden", String(!this.flipped));
    for (const b of grades.querySelectorAll("button"))
      b.tabIndex = this.flipped ? 0 : -1;
    if (this.flipped && this.app.settings().dir === "en") this.autoplay();
  }

  private grade(g: Grade): void {
    if (!this.cur || !this.flipped) return;
    const id = this.cur.id;
    const prev = this.app.store.get<Srs>("srs", id);
    const now = Date.now();
    const s = sched(prev, g, now);
    this.app.store.put("srs", id, s);
    if (!prev) this.app.setDayN(this.app.dayN() + 1);
    this.queue = afterGrade(this.queue, s, now);
    this.graded++;
    this.render(true);
  }

  private say(): void {
    if (!this.cur) return;
    if (!this.app.play(this.cur))
      toast("Audio for this card hasn't been generated yet.");
  }

  private autoplay(): void {
    if (this.cur && this.app.settings().autoplay) this.app.play(this.cur);
  }

  private onClick(e: MouseEvent): void {
    const t = (e.target as HTMLElement).closest<HTMLElement>("button,#fc");
    if (!t) return;
    if (t.matches("[data-say]")) {
      e.stopPropagation();
      this.say();
    } else if (t.id === "fc") this.flip();
    else if (t.dataset.g) this.grade(Number(t.dataset.g) as Grade);
    else if (t.id === "c-more") {
      this.app.setDayN(this.app.dayN() - 10);
      this.rebuild(true);
    }
  }

  private onKey(e: KeyboardEvent): void {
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

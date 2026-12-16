import type { App } from "../app";
import type { Card } from "../deck";
import { ICON } from "../icons";
import { dur, type Srs } from "../scheduler";
import { esc } from "../text";
import { $ } from "../ui";
import { editCard } from "./editor";

const ALL = "All groups";
/** Rows built per idle slice while the Deck is still hidden. */
const CHUNK = 120;
/** Offscreen rows shown or hidden per idle slice after a search. */
const TAIL = 300;

/** One list row and what it shows, so a change touches only the rows it affects. */
interface Row {
  el: HTMLElement;
  card: Card;
  /** Lowercase "kr en", what search matches against. */
  key: string;
  /** The status shown: class suffix and text. */
  cls: string;
  st: string;
  /** Shown now, and shown by the current search and group (the same once applied). */
  on: boolean;
  want: boolean;
}

const idle: (fn: () => void) => void =
  typeof requestIdleCallback === "function"
    ? (fn) => requestIdleCallback(fn, { timeout: 300 })
    : (fn) => setTimeout(fn, 16);

/**
 * The Deck tab: search, filter and edit cards. The list is built once, in idle time before the
 * Deck is first opened; searching and the group filter only hide and show rows, and a store
 * change updates only the rows whose card or progress changed.
 */
export class DeckView {
  private root = $("#v-deck");
  private list: HTMLElement;
  private empty: HTMLElement;
  private q: HTMLInputElement;
  private sel: HTMLSelectElement;
  private meta: HTMLElement;
  private rows: Row[] = [];
  private byId = new Map<string, Row>();
  /** Cards still to build, first to last; null once every row exists. */
  private pending: Card[] | null;
  /** Cards changed since the rows were last matched to them. */
  private dirty = false;
  private groups = "";
  private learned = 0;
  /** Matching rows that can be on screen: rows are at least 63px tall, and one extra. */
  private screenRows = 0;
  /** Offscreen rows still to show or hide for the current search, first to last. */
  private tail: Row[] = [];
  private tailing = false;
  /** Decodes the clips of rows coming into view, so their speakers sound at once. */
  private near = new IntersectionObserver(
    (es) => {
      const ids = [];
      for (const e of es)
        if (e.isIntersecting) ids.push(this.rowCard(e.target)?.id ?? "");
      this.app.prefetch(ids);
    },
    { rootMargin: "50% 0px" },
  );
  private toWatch: Element[] = [];

  constructor(
    private app: App,
    private changed: () => void,
  ) {
    this.root.innerHTML = `
      <header class="page-head">
        <h1>Deck</h1>
        <a class="icon-btn" href="#settings" data-nav aria-label="Settings">${ICON.gear}</a>
        <button type="button" class="btn primary small" id="d-add">${ICON.plus}<span>New card</span></button>
      </header>
      <div class="filters">
        <label class="search">${ICON.search}<span class="sr">Search</span><input id="d-q" type="search" placeholder="Search words" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <label class="select"><span class="sr">Group</span><select id="d-group"></select></label>
      </div>
      <p class="list-meta" id="d-meta"></p>
      <ul class="word-list" id="d-list"><li class="empty-row" hidden>No cards match. Try fewer letters, or add it as a new card.</li></ul>`;
    this.list = $("#d-list");
    this.empty = $(".empty-row", this.list);
    this.q = $<HTMLInputElement>("#d-q");
    this.sel = $<HTMLSelectElement>("#d-group");
    this.meta = $("#d-meta");
    this.q.addEventListener("input", () => this.filter());
    this.sel.addEventListener("change", () => this.filter());
    $("#d-add").addEventListener("click", () =>
      editCard(this.app, null, this.changed),
    );
    this.app.player.speakers(this.list, "[data-say]", (b) => {
      const c = this.rowCard(b);
      if (c) this.app.play(c);
    });
    this.list.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      const c = this.rowCard(t);
      if (c && !t.closest("[data-say]")) editCard(this.app, c, this.changed);
    });
    // Mark changes made while hidden; while shown (an edit here, a sync), apply them now.
    this.app.store.onChange(() => {
      this.dirty = true;
      if (!this.root.hidden) this.update();
    });
    const measure = () => {
      this.screenRows = Math.ceil(innerHeight / 60) + 1;
    };
    measure();
    addEventListener("resize", measure);
    this.pending = [...this.app.cards()];
    this.syncGroups(this.pending);
    idle(() => this.buildSome());
  }

  /** Called when the tab is shown. */
  show(): void {
    this.update();
  }

  /** Builds the next slice of rows, then schedules the next one. */
  private buildSome(): void {
    if (!this.pending) return;
    this.append(this.pending.splice(0, CHUNK));
    if (this.pending.length) idle(() => this.buildSome());
    else this.pending = null;
  }

  private append(cards: Card[]): void {
    if (!cards.length) return;
    const now = Date.now();
    const t = document.createElement("template");
    t.innerHTML = cards.map((c) => this.rowHTML(c, now)).join("");
    const els = t.content.children;
    for (let i = 0; i < cards.length; i++)
      this.track(cards[i], els[i] as HTMLElement);
    this.list.insertBefore(t.content, this.empty);
  }

  private track(c: Card, el: HTMLElement): Row {
    const st = el.querySelector(".row-st") as HTMLElement;
    const r: Row = {
      el,
      card: c,
      key: `${c.kr} ${c.en}`.toLowerCase(),
      cls: st.className,
      st: st.textContent ?? "",
      on: true,
      want: true,
    };
    this.rows.push(r);
    this.byId.set(c.id, r);
    this.watch(el);
    return r;
  }

  /** Brings the list up to date: rows for changed cards, then statuses, then the filter. */
  private update(): void {
    if (this.pending) {
      this.append(this.pending);
      this.pending = null;
    }
    if (this.dirty) {
      this.dirty = false;
      this.syncCards();
    }
    this.syncStatus();
    this.filter();
  }

  /** Matches the rows to the cards: new, edited, hidden or deleted cards and their order. */
  private syncCards(): void {
    const cards = this.app.cards();
    const now = Date.now();
    const next: Row[] = [];
    let same = cards.length === this.rows.length;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      let r = this.byId.get(c.id);
      if (!r) {
        const t = document.createElement("template");
        t.innerHTML = this.rowHTML(c, now);
        r = this.track(c, t.content.firstElementChild as HTMLElement);
        this.rows.pop();
      } else if (r.card !== c) this.edit(r, c, now);
      if (same && this.rows[i] !== r) same = false;
      next.push(r);
    }
    if (!same) {
      const keep = new Set(next);
      for (const r of this.rows)
        if (!keep.has(r)) {
          r.el.remove();
          this.unwatch(r.el);
          this.byId.delete(r.card.id);
        }
      let at: ChildNode | null = this.list.firstChild;
      for (const r of next) {
        if (r.el === at) at = at.nextSibling;
        else this.list.insertBefore(r.el, at);
      }
      this.rows = next;
    }
    this.syncGroups(cards);
  }

  /** A card's text changed: rebuild its row. */
  private edit(r: Row, c: Card, now: number): void {
    const prev = r.card;
    r.card = c;
    if (prev.kr === c.kr && prev.en === c.en && prev.group === c.group) return;
    const t = document.createElement("template");
    t.innerHTML = this.rowHTML(c, now);
    const el = t.content.firstElementChild as HTMLElement;
    el.hidden = !r.on;
    r.el.replaceWith(el);
    this.unwatch(r.el);
    this.watch(el);
    r.el = el;
    r.key = `${c.kr} ${c.en}`.toLowerCase();
    const st = el.querySelector(".row-st") as HTMLElement;
    r.cls = st.className;
    r.st = st.textContent ?? "";
  }

  /** Writes only the statuses that changed (progress, or time passing), and counts learned cards. */
  private syncStatus(): void {
    const now = Date.now();
    let learned = 0;
    for (const r of this.rows) {
      const s = this.app.store.get<Srs>("srs", r.card.id);
      if ((s?.reps ?? 0) > 0) learned++;
      const [cls, st] = status(s, now);
      if (cls === r.cls && st === r.st) continue;
      const el = r.el.querySelector(".row-st") as HTMLElement;
      el.className = cls;
      el.textContent = st;
      r.cls = cls;
      r.st = st;
    }
    this.learned = learned;
  }

  private syncGroups(cards: Card[]): void {
    const groups = [ALL, ...new Set(cards.map((c) => c.group))];
    const key = groups.join("\n");
    if (key === this.groups) return;
    this.groups = key;
    const cur = this.sel.value || ALL;
    this.sel.innerHTML = groups
      .map((g) => `<option${g === cur ? " selected" : ""}>${esc(g)}</option>`)
      .join("");
    if (!groups.includes(cur)) this.sel.value = ALL;
  }

  /**
   * Shows the rows that match the search and group; HTML is never rebuilt. The rows that can be
   * on screen change at once; the offscreen rest follow in idle slices.
   */
  private filter(): void {
    const q = this.q.value.trim().toLowerCase();
    const g = this.sel.value || ALL;
    let n = 0;
    const tail: Row[] = [];
    for (const r of this.rows) {
      const on = (g === ALL || r.card.group === g) && (!q || r.key.includes(q));
      if (on) n++;
      r.want = on;
      if (on === r.on) continue;
      if (n <= this.screenRows) apply(r);
      else tail.push(r);
    }
    this.tail = tail;
    if (tail.length) this.finishTail();
    this.empty.hidden = n > 0;
    const total = num(this.rows.length);
    const meta =
      q || g !== ALL
        ? `${num(n)} of ${total} cards`
        : `${total} cards · ${num(this.learned)} learned`;
    if (this.meta.textContent !== meta) this.meta.textContent = meta;
  }

  /** Applies the offscreen part of the last search, a slice per idle callback. */
  private finishTail(): void {
    if (this.tailing) return;
    this.tailing = true;
    idle(() => {
      this.tailing = false;
      for (const r of this.tail.splice(0, TAIL)) apply(r);
      if (this.tail.length) this.finishTail();
    });
  }

  private rowCard(el: Element): Card | undefined {
    return this.app.card(
      el.closest<HTMLElement>("[data-id]")?.dataset.id ?? "",
    );
  }

  /** Watches a row's speaker for prefetching; watching every row costs a few ms, so at idle. */
  private watch(row: HTMLElement): void {
    const b = row.querySelector("[data-say]");
    if (!b) return;
    this.toWatch.push(b);
    if (this.toWatch.length > 1) return;
    idle(() => {
      for (const b of this.toWatch.splice(0))
        if (b.isConnected) this.near.observe(b);
    });
  }

  private unwatch(row: HTMLElement): void {
    const b = row.querySelector("[data-say]");
    if (b) this.near.unobserve(b);
  }

  private rowHTML(c: Card, now: number): string {
    const [cls, st] = status(this.app.store.get<Srs>("srs", c.id), now);
    const audio = this.app.clip(c);
    return `<li class="word-row" data-id="${esc(c.id)}">
              <button type="button" class="row-main" aria-label="Edit ${esc(c.kr)}">
                <span class="row-kr" lang="mfe">${esc(c.kr)}</span>
                <span class="row-en">${esc(c.en)}</span>
                <span class="${cls}">${esc(st)}</span>
              </button>
              ${audio ? `<button type="button" class="speaker small" data-say aria-label="Play ${esc(c.kr)}">${ICON.speaker}</button>` : ""}
            </li>`;
  }
}

/** Shows or hides a row as the current search wants. */
function apply(r: Row): void {
  if (r.on === r.want) return;
  r.on = r.want;
  r.el.hidden = !r.want;
}

/** 1234 as "1,234", like toLocaleString("en") without loading Intl on the first Deck open. */
function num(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** A row's status: its class and text ("new", "due", or the time until it's due). */
function status(s: Srs | undefined, now: number): [string, string] {
  if (!s) return ["row-st is-new", "new"];
  if (s.due <= now) return ["row-st is-due", "due"];
  return ["row-st", dur(s.due - now)];
}

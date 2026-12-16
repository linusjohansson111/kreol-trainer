import type { App } from "../app";
import type { Card } from "../deck";
import { ICON } from "../icons";
import { dur } from "../scheduler";
import { esc } from "../text";
import { $, $$ } from "../ui";
import { editCard } from "./editor";

/** The Deck tab: search, filter and edit cards. */
export class DeckView {
  private root = $("#v-deck");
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
  /** Watching every row costs a few ms, so it waits until the list has rendered. */
  private watch = 0;

  constructor(
    private app: App,
    private changed: () => void,
  ) {
    this.root.innerHTML = `
      <header class="page-head">
        <h1>Deck</h1>
        <a class="icon-btn" href="#settings" aria-label="Settings">${ICON.gear}</a>
        <button type="button" class="btn primary small" id="d-add">${ICON.plus}<span>New card</span></button>
      </header>
      <div class="filters">
        <label class="search">${ICON.search}<span class="sr">Search</span><input id="d-q" type="search" placeholder="Search words" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <label class="select"><span class="sr">Group</span><select id="d-group"></select></label>
      </div>
      <p class="list-meta" id="d-meta"></p>
      <ul class="word-list" id="d-list"></ul>`;
    $("#d-q").addEventListener("input", () => this.render());
    $("#d-group").addEventListener("change", () => this.render());
    $("#d-add").addEventListener("click", () =>
      editCard(this.app, null, () => this.after()),
    );
    const list = $("#d-list");
    this.app.player.speakers(list, "[data-say]", (b) => {
      const c = this.rowCard(b);
      if (c) this.app.play(c);
    });
    list.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      const c = this.rowCard(t);
      if (c && !t.closest("[data-say]"))
        editCard(this.app, c, () => this.after());
    });
  }

  private rowCard(el: Element): Card | undefined {
    return this.app.card(
      el.closest<HTMLElement>("[data-id]")?.dataset.id ?? "",
    );
  }

  private after(): void {
    this.render();
    this.changed();
  }

  render(): void {
    const cards = this.app.cards();
    const groups = ["All groups", ...new Set(cards.map((c) => c.group))];
    const sel = $<HTMLSelectElement>("#d-group");
    const cur = sel.value || "All groups";
    sel.innerHTML = groups
      .map((g) => `<option${g === cur ? " selected" : ""}>${esc(g)}</option>`)
      .join("");
    if (!groups.includes(cur)) sel.value = "All groups";
    const q = $<HTMLInputElement>("#d-q").value.trim().toLowerCase();
    const g = sel.value;
    const srs = this.app.srsAll();
    const now = Date.now();
    const list = cards.filter(
      (c) =>
        (g === "All groups" || c.group === g) &&
        (!q || `${c.kr} ${c.en}`.toLowerCase().includes(q)),
    );
    const learned = cards.filter((c) => (srs[c.id]?.reps ?? 0) > 0).length;
    $("#d-meta").textContent =
      q || g !== "All groups"
        ? `${list.length.toLocaleString("en")} of ${cards.length.toLocaleString("en")} cards`
        : `${cards.length.toLocaleString("en")} cards · ${learned.toLocaleString("en")} learned`;
    $("#d-list").innerHTML = list.length
      ? list
          .map((c) => {
            const s = srs[c.id];
            const st = !s ? "new" : s.due <= now ? "due" : dur(s.due - now);
            const audio = this.app.clip(c);
            return `<li class="word-row" data-id="${esc(c.id)}">
              <button type="button" class="row-main" aria-label="Edit ${esc(c.kr)}">
                <span class="row-kr" lang="mfe">${esc(c.kr)}</span>
                <span class="row-en">${esc(c.en)}</span>
                <span class="row-st${!s ? " is-new" : s.due <= now ? " is-due" : ""}">${esc(st)}</span>
              </button>
              ${audio ? `<button type="button" class="speaker small" data-say aria-label="Play ${esc(c.kr)}">${ICON.speaker}</button>` : ""}
            </li>`;
          })
          .join("")
      : '<li class="empty-row">No cards match. Try fewer letters, or add it as a new card.</li>';
    this.near.disconnect();
    clearTimeout(this.watch);
    this.watch = window.setTimeout(() => {
      for (const b of $$("#d-list [data-say]")) this.near.observe(b);
    }, 50);
  }
}

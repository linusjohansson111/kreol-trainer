import "./styles.css";
import { App } from "./app";
import { initSheet } from "./ui";
import { CardsView } from "./views/cards";
import { DeckView } from "./views/deck";
import { ListenView } from "./views/listen";
import { SettingsView } from "./views/settings";

const VIEWS = ["cards", "listen", "deck", "settings"] as const;
type View = (typeof VIEWS)[number];

const app = new App();
app.player.unlockOn(document);
initSheet();
let view: View | "" = "";
const roots = VIEWS.map(
  (v) => [v, document.getElementById(`v-${v}`) as HTMLElement] as const,
);
const tabs = [...document.querySelectorAll<HTMLElement>(".tabbar a")];
const views = document.querySelector(".views") as HTMLElement;

const cards = new CardsView(app, () => view === "cards");

// Listen, Deck and Settings are set up once the first card is on screen (or when one of them
// is opened first).
interface Later {
  deck: DeckView;
  listen: ListenView;
  settings: SettingsView;
}
let later: Later | null = null;

function setUpLater(): Later {
  later ??= {
    deck: new DeckView(app, () => cards.invalidate()),
    listen: new ListenView(
      app,
      () => view === "listen",
      () => cards.invalidate(),
    ),
    settings: new SettingsView(app, (force) => cards.invalidate(force)),
  };
  return later;
}

/**
 * Shows the view named by the hash, or the given one (a tap; the hash follows once the frame
 * has painted). Showing a view only toggles visibility; each view updates only what changed.
 */
function route(to?: string): void {
  const h = to ?? location.hash.slice(1);
  const v: View = (VIEWS as readonly string[]).includes(h)
    ? (h as View)
    : "cards";
  if (to !== undefined) syncHash();
  if (v === view) return;
  const rest = v === "cards" ? later : setUpLater();
  const prev = view;
  // Leave nothing focused in the view being hidden: a field being edited commits (its change
  // event lands before the next view renders), and keys don't go to a view that's not shown.
  const f = document.activeElement;
  if (prev && f instanceof HTMLElement && f.closest(".view")) f.blur();
  view = v;
  // A caret left in a hidden view makes Chrome walk the whole (hidden) Deck list on later taps.
  // (Not at launch: reading the selection forces a layout.)
  const sel = prev ? getSelection() : null;
  if (sel?.rangeCount) sel.removeAllRanges();
  for (const [x, el] of roots) el.hidden = x !== v;
  views.dataset.view = v;
  const tab = v === "settings" ? "deck" : v;
  for (const a of tabs) {
    if (a.dataset.tab === tab) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  if (v !== "listen") rest?.listen.leave();
  if (v === "cards") cards.show();
  else if (v === "listen") rest?.listen.show();
  else if (v === "deck") rest?.deck.show();
  else rest?.settings.show();
  if (prev) window.scrollTo({ top: 0 });
}

// Setting location.hash takes a couple of milliseconds, so a tap updates it after the frame:
// to the view shown by then, which makes its hashchange a no-op.
let hashPending = false;
let ownHash = "";
function syncHash(): void {
  if (hashPending) return;
  hashPending = true;
  requestAnimationFrame(() =>
    setTimeout(() => {
      hashPending = false;
      if (!view || location.hash === `#${view}`) return;
      ownHash = `#${view}`;
      location.hash = view;
    }),
  );
}

// The tab bar and the Settings gear switch on pointerdown, like native iOS tab bars. The click
// that follows is swallowed, so it neither navigates again nor lands in the view just shown.
// Keyboard activation still comes as a plain click and follows the link.
const NAV = ".tabbar a, a[data-nav]";
let swallowClick = false;
document.addEventListener("pointerdown", (e) => {
  swallowClick = false;
  if (!e.isPrimary || e.button !== 0) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element).closest<HTMLAnchorElement>(NAV);
  if (!a) return;
  swallowClick = true;
  route(a.hash.slice(1));
});
document.addEventListener("pointercancel", () => {
  swallowClick = false;
});
document.addEventListener(
  "click",
  (e) => {
    if (!swallowClick) return;
    swallowClick = false;
    e.preventDefault();
    e.stopPropagation();
    // Its mousedown may have put a caret in the view just shown.
    const sel = getSelection();
    if (sel?.rangeCount) sel.removeAllRanges();
  },
  true,
);

// Records merged in from another device: refresh what depends on them. Deck and Settings
// follow the store themselves.
app.store.onChange((origin) => {
  if (origin !== "remote") return;
  cards.invalidate();
  later?.listen.refresh();
});

addEventListener("hashchange", (e) => {
  // Our own update after a tap: that view (or a later one) is already shown.
  if (ownHash && new URL(e.newURL).hash === ownHash) {
    ownHash = "";
    return;
  }
  route();
});
addEventListener("online", () => void app.syncer.now());
// Another tab of the app saved records: merge them so the tabs don't overwrite each other.
addEventListener("storage", (e) => app.store.absorb(e.key, e.newValue));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void app.syncer.now();
});

// The audio manifest is part of the bundle, so the first card renders without waiting on a
// fetch. The other tabs are set up after that frame has painted.
route();
requestAnimationFrame(() =>
  setTimeout(() => {
    setUpLater();
    void app.syncer.now();
  }),
);

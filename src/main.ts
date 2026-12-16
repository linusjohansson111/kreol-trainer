import "./styles.css";
import { App } from "./app";
import { $, initSheet } from "./ui";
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

const cards = new CardsView(app, () => view === "cards");
const deck = new DeckView(app, () => cards.invalidate());
const listen = new ListenView(
  app,
  () => view === "listen",
  () => cards.invalidate(),
);
const settings = new SettingsView(app, (force) => cards.invalidate(force));

function route(): void {
  const h = location.hash.slice(1);
  const v: View = (VIEWS as readonly string[]).includes(h)
    ? (h as View)
    : "cards";
  const prev = view;
  view = v;
  for (const x of VIEWS) $(`#v-${x}`).hidden = x !== v;
  const tab = v === "settings" ? "deck" : v;
  for (const a of document.querySelectorAll<HTMLElement>(".tabbar a")) {
    if (a.dataset.tab === tab) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  if (v !== "listen") listen.leave();
  if (v === "cards") cards.show();
  else if (v === "listen") listen.show();
  else if (v === "deck") deck.render();
  else settings.render();
  if (prev && prev !== v) window.scrollTo({ top: 0 });
}

// Records merged in from another device: refresh whatever is on screen.
app.store.onChange((origin) => {
  if (origin !== "remote") return;
  cards.invalidate();
  listen.refresh();
  if (view === "deck") deck.render();
  if (view === "settings") settings.render();
});

addEventListener("hashchange", route);
addEventListener("online", () => void app.syncer.now());
// Another tab of the app saved records: merge them so the tabs don't overwrite each other.
addEventListener("storage", (e) => app.store.absorb(e.key, e.newValue));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void app.syncer.now();
});

// Wait briefly for the audio manifest so the first card knows whether it has audio.
const audio = app.loadAudio();
let routed = false;
void Promise.race([audio, new Promise((r) => setTimeout(r, 1200))]).then(() => {
  routed = true;
  route();
  void app.syncer.now();
});
void audio.then(() => {
  if (routed) cards.invalidate();
});

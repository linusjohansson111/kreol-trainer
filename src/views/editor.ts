import type { App } from "../app";
import { type Card, customId, MY_CARDS } from "../deck";
import { ICON } from "../icons";
import { esc } from "../text";
import { $, closeSheet, openSheet, toast } from "../ui";

/** Opens the card editor: a new card (optionally prefilled) or an existing one. */
export function editCard(
  app: App,
  card: Card | null,
  after: () => void,
  pre: Partial<Card> = {},
): void {
  const isNew = !card;
  const c = card ?? {
    kr: "",
    ipa: "",
    en: "",
    note: "",
    group: MY_CARDS,
    ...pre,
  };
  const rec = card ? app.cardRecord(card.id) : undefined;
  const edited = !!card?.builtin && !!rec && !rec.hidden;
  const body = openSheet(
    `<h2>${isNew ? "New card" : "Edit card"}</h2>
    <div class="fields">
      <label class="field"><span>Kreol</span><input id="ek" lang="mfe" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(c.kr)}"></label>
      <label class="field"><span>English</span><input id="ee" autocomplete="off" value="${esc(c.en)}"></label>
      <label class="field"><span>IPA</span><input id="ei" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(c.ipa)}" placeholder="e.g. mɑ̃ze"></label>
      <label class="field"><span>Note</span><input id="en" autocomplete="off" value="${esc(c.note)}"></label>
    </div>
    <p class="audio-state" id="eaudio"></p>
    <p class="form-error" id="eerr" hidden>Write the Kreol first.</p>
    <div class="sheet-actions">
      ${edited ? '<button type="button" class="btn" id="ereset">Undo my edits</button>' : ""}
      ${!isNew ? `<button type="button" class="btn danger" id="edel">${ICON.trash}<span>${card?.builtin ? "Hide card" : "Delete card"}</span></button>` : ""}
      <span class="spacer"></span>
      <button type="button" class="btn" data-close>Cancel</button>
      <button type="button" class="btn primary" id="esave">Save</button>
    </div>`,
    isNew ? "New card" : "Edit card",
  );
  const val = () => ({
    kr: $<HTMLInputElement>("#ek", body).value.trim(),
    en: $<HTMLInputElement>("#ee", body).value.trim(),
    ipa: $<HTMLInputElement>("#ei", body)
      .value.trim()
      .replace(/^\/|\/$/g, ""),
    note: $<HTMLInputElement>("#en", body).value.trim(),
  });
  /** The clip the editor's speaker plays. */
  let test: string | null = null;
  const audioState = () => {
    const kr = val().kr;
    const el = $("#eaudio", body);
    test = card && kr ? app.clip({ ...card, kr }) : null;
    if (!card || !kr) {
      el.innerHTML = `${ICON.speakerOff}<span>Audio is generated for new cards in the next batch.</span>`;
      return;
    }
    el.innerHTML = test
      ? `<button type="button" class="speaker small" id="etest" aria-label="Play ${esc(kr)}">${ICON.speaker}</button><span>Audio ready</span>`
      : `${ICON.speakerOff}<span>Audio pending${kr !== card.kr ? " for the new spelling" : ""}</span>`;
    if (test) app.player.prefetch([test]);
  };
  app.player.speakers($("#eaudio", body), "#etest", () => {
    if (test) app.player.play(test);
  });
  audioState();
  $("#ek", body).addEventListener("input", audioState);

  $("#esave", body).addEventListener("click", () => {
    const x = val();
    if (!x.kr) {
      $("#eerr", body).hidden = false;
      $("#ek", body).focus();
      return;
    }
    if (!card) {
      app.store.put("cards", customId(x.kr), {
        ...x,
        group: pre.group || MY_CARDS,
        custom: true,
      });
      toast("Card added. It joins your new cards.");
    } else if (card.builtin) app.store.put("cards", card.id, x);
    else app.store.put("cards", card.id, { ...rec, ...x });
    closeSheet();
    after();
  });
  body.querySelector("#edel")?.addEventListener("click", () => {
    if (!card) return;
    if (card.builtin) app.store.put("cards", card.id, { hidden: true });
    else app.store.del("cards", card.id);
    app.store.del("srs", card.id);
    closeSheet();
    after();
  });
  body.querySelector("#ereset")?.addEventListener("click", () => {
    if (!card) return;
    app.store.del("cards", card.id);
    closeSheet();
    after();
  });
}

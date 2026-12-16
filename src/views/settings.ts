import type { App } from "../app";
import { ICON } from "../icons";
import { esc } from "../text";
import { $, ago, closeSheet, openSheet, toast } from "../ui";

/** Settings: study options, gist sync, progress reset and About. */
export class SettingsView {
  private root = $("#v-settings");
  private syncHTML = "";

  constructor(
    private app: App,
    private changed: (force?: boolean) => void,
  ) {
    this.root.innerHTML = `
      <header class="page-head">
        <a class="back" href="#deck">${ICON.chevronLeft}<span>Deck</span></a>
        <h1>Settings</h1>
      </header>

      <h2 class="group-title">Study</h2>
      <div class="group">
        <label class="row"><span>New cards per day</span><input id="s-new" type="number" inputmode="numeric" min="0" max="200"></label>
        <label class="row"><span>Play Kreol audio automatically</span><input id="s-auto" type="checkbox" class="switch" role="switch"></label>
      </div>
      <p class="group-foot">The Kreol side plays its clip when it appears. The speaker button always works.</p>

      <h2 class="group-title">Sync</h2>
      <div class="group" id="s-sync"></div>
      <p class="group-foot">Your progress, cards, meanings and transcripts sync through one private gist named <code>kreol-trainer-sync.json</code>. Recordings stay on each device. Listen's Library reads recordings from a second private gist, “Kreol trainer media”, with the same token. Create a token at <a href="https://github.com/settings/tokens/new?scopes=gist&amp;description=Kreol%20trainer" target="_blank" rel="noopener">github.com/settings/tokens</a> with only the <b>gist</b> scope. It's stored on this device only.</p>

      <h2 class="group-title">Progress</h2>
      <div class="group">
        <button type="button" class="row danger" id="s-reset">Reset all card progress</button>
      </div>

      <h2 class="group-title">About</h2>
      <div class="about">
        <p>Card audio is spoken by Meta's MMS-TTS Mauritian Creole voice (<a href="https://huggingface.co/facebook/mms-tts-mfe" target="_blank" rel="noopener">facebook/mms-tts-mfe</a>), licensed <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC-BY-NC 4.0</a>. A card says “Audio pending” until a clip has been made from its current spelling.</p>
        <p>The deck is 1,000 single words ranked from most to least common, then about 200 phrases. No measured frequency list exists for Mauritian Creole, so the ranking is an informed estimate. The IPA is approximate: about 120 entries were written by hand and the rest generated from the standard spelling (Lortograf). None have been checked by a native speaker, so edit any card if a tutor tells you otherwise.</p>
      </div>`;

    $("#s-new").addEventListener("change", (e) => {
      const el = e.target as HTMLInputElement;
      const n = Math.max(0, Math.min(200, Number.parseInt(el.value, 10) || 0));
      el.value = String(n);
      this.app.setSettings({ newPerDay: n });
      this.changed();
    });
    $("#s-auto").addEventListener("change", (e) => {
      this.app.setSettings({
        autoplay: (e.target as HTMLInputElement).checked,
      });
    });
    $("#s-reset").addEventListener("click", () => this.confirmReset());
    $("#s-sync").addEventListener("click", (e) => {
      const t = (e.target as HTMLElement).closest("button");
      if (!t) return;
      if (t.id === "s-token-save") {
        const v = $<HTMLInputElement>("#s-token").value;
        if (!v.trim()) return;
        this.app.syncer.setToken(v);
      } else if (t.id === "s-now") void this.app.syncer.now();
      else if (t.id === "s-token-remove") {
        this.app.syncer.setToken("");
        toast("Sync is off on this device. Your data stays here.");
      }
      this.renderSync();
    });
    this.app.syncer.onStatus(() => {
      if (!this.root.hidden) this.renderSync();
    });
    // Records merged in from another device while Settings is open.
    this.app.store.onChange((origin) => {
      if (origin === "remote" && !this.root.hidden) this.show();
    });
  }

  /** Called when the tab is shown: writes only what changed. */
  show(): void {
    const s = this.app.settings();
    const n = $<HTMLInputElement>("#s-new");
    if (n.value !== String(s.newPerDay)) n.value = String(s.newPerDay);
    const a = $<HTMLInputElement>("#s-auto");
    if (a.checked !== s.autoplay) a.checked = s.autoplay;
    this.renderSync();
  }

  private renderSync(): void {
    const st = this.app.syncer.state;
    if (!st.token) {
      this.setSync(`
        <label class="row stack"><span>GitHub token</span>
          <input id="s-token" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="ghp_… or github_pat_…">
        </label>
        <div class="row"><span class="muted">Not set up. Everything stays on this device.</span><button type="button" class="btn primary small" id="s-token-save">Save token</button></div>`);
      return;
    }
    const last = st.lastSync;
    const status = this.app.syncer.syncing
      ? '<span class="sync-state">Syncing…</span>'
      : !last
        ? '<span class="sync-state">Not synced yet</span>'
        : last.ok
          ? `<span class="sync-state ok">Synced ${esc(ago(last.at))}</span>`
          : `<span class="sync-state error">${esc(last.error ?? "Sync failed.")}<small>Tried ${esc(ago(last.at))}. Study keeps working on this device.</small></span>`;
    this.setSync(`
      <div class="row">${status}<button type="button" class="btn small" id="s-now"${this.app.syncer.syncing ? " disabled" : ""}>Sync now</button></div>
      <div class="row"><span class="muted">Token saved on this device</span><button type="button" class="btn small danger" id="s-token-remove">Remove</button></div>`);
  }

  private setSync(html: string): void {
    if (html === this.syncHTML) return;
    this.syncHTML = html;
    $("#s-sync").innerHTML = html;
  }

  private confirmReset(): void {
    const body = openSheet(
      `<h2>Reset all card progress?</h2>
      <p>Every card goes back to new and today's count starts again, here and on your other devices after they sync. Your recordings, meanings and card edits are kept.</p>
      <div class="sheet-actions"><span class="spacer"></span><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary danger-fill" id="r-ok">Reset progress</button></div>`,
      "Reset all card progress",
    );
    $("#r-ok", body).addEventListener("click", () => {
      this.app.store.delMany("srs", Object.keys(this.app.srsAll()));
      this.app.setDayN(0);
      closeSheet();
      this.changed(true);
      toast("Progress reset.");
    });
  }
}

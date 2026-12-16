// Browser checks of the production build in Chromium (iPhone size, touch): the first card
// renders without fetching anything, the tab bar acts on pointerdown, and the Deck catches up
// on changes made while it was hidden. Skipped where Playwright's Chromium isn't installed.
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";
import { build, type PreviewServer, preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hasBrowser = existsSync(chromium.executablePath());
let out = "";
let server: PreviewServer;
let browser: Browser;
let url = "";

type Log = (string | number | boolean)[][];

describe.skipIf(!hasBrowser)("in the browser", () => {
  beforeAll(async () => {
    out = mkdtempSync(join(tmpdir(), "kreol-nav-"));
    await build({
      logLevel: "silent",
      build: { outDir: out, emptyOutDir: true },
    });
    const port = await new Promise<number>((resolve) => {
      const s = createServer().listen(0, () => {
        const a = s.address();
        s.close(() => resolve(typeof a === "object" && a ? a.port : 0));
      });
    });
    server = await preview({
      build: { outDir: out },
      preview: { port, strictPort: true },
      logLevel: "silent",
    });
    url = server.resolvedUrls?.local[0] ?? "";
    browser = await chromium.launch();
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(out, { recursive: true, force: true });
  });

  /** A fresh device: no saved progress, no service worker (so every request is visible). */
  const device = () =>
    browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      serviceWorkers: "block",
    });

  /** Opens the app and waits for the other tabs, which load after the first card. */
  async function open(): Promise<Page> {
    const page = await (await device()).newPage();
    await page.goto(url);
    await page.waitForSelector("#c-box .card");
    await page.waitForSelector("#d-list", { state: "attached" });
    return page;
  }

  const shown = (page: Page, v: string) =>
    page.evaluate(
      (v) => !document.querySelector<HTMLElement>(`#v-${v}`)?.hidden,
      v,
    );

  it("renders the first card, with its audio, without fetching the manifest", async () => {
    const ctx = await device();
    const asked: string[] = [];
    await ctx.route("**/audio/manifest.json*", (r) => {
      asked.push(r.request().url());
      return r.abort();
    });
    const page = await ctx.newPage();
    await page.goto(url);
    await page.waitForSelector("#c-box .card");
    expect(await page.locator("#fc [data-say]").getAttribute("class")).toBe(
      "speaker",
    );
    expect(asked).toEqual([]);
    await ctx.close();
  }, 30_000);

  it("launches offline from the service worker's precache", async () => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    const page = await ctx.newPage();
    await page.goto(url);
    await page.waitForFunction(
      async () =>
        !!(await navigator.serviceWorker.ready) &&
        !!navigator.serviceWorker.controller,
      null,
      { timeout: 20_000 },
    );
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForSelector("#c-box .card");
    expect(await page.locator("#fc [data-say]").getAttribute("class")).toBe(
      "speaker",
    );
    await page.locator('.tabbar a[data-tab="deck"]').tap();
    await page.waitForSelector('#d-list [data-id="b-mo"]');
    await ctx.close();
  }, 30_000);

  it("switches tabs on pointerdown, and the click that follows doesn't navigate again", async () => {
    const page = await open();
    await page.evaluate(() => {
      const w = window as unknown as { log: Log };
      w.log = [];
      // Window listeners run after the app's document listeners.
      addEventListener("pointerdown", () =>
        w.log.push([
          "shown during pointerdown",
          !document.querySelector<HTMLElement>("#v-deck")?.hidden,
          !document.querySelector<HTMLElement>("#v-settings")?.hidden,
        ]),
      );
      addEventListener(
        "click",
        (e) =>
          setTimeout(() => w.log.push(["click prevented", e.defaultPrevented])),
        true,
      );
      for (const v of ["deck", "settings"])
        new MutationObserver((m) =>
          w.log.push([`#v-${v} hidden changes`, m.length]),
        ).observe(document.querySelector(`#v-${v}`) as Node, {
          attributeFilter: ["hidden"],
        });
    });
    const log = () =>
      page.evaluate(() => {
        const w = window as unknown as { log: Log };
        const l = w.log;
        w.log = [];
        return l;
      });

    await page.locator('.tabbar a[data-tab="deck"]').tap();
    await page.waitForFunction(() => location.hash === "#deck");
    await page.waitForTimeout(100);
    expect(await log()).toEqual(
      expect.arrayContaining([
        ["shown during pointerdown", true, false],
        ["#v-deck hidden changes", 1],
        ["click prevented", true],
      ]),
    );

    // The gear's click lands in Settings, which replaced the Deck under the finger.
    await page.locator('#v-deck a[href="#settings"]').tap();
    await page.waitForFunction(() => location.hash === "#settings");
    await page.waitForTimeout(100);
    const l = await log();
    expect(l).toEqual(
      expect.arrayContaining([
        ["shown during pointerdown", false, true],
        ["click prevented", true],
      ]),
    );
    expect(l.filter((e) => e[0] === "#v-settings hidden changes")).toEqual([
      ["#v-settings hidden changes", 1],
    ]);
    expect(await shown(page, "settings")).toBe(true);

    // Keyboard activation has no pointerdown: the link's own navigation still works.
    await page.locator('.tabbar a[data-tab="listen"]').focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () => !document.querySelector<HTMLElement>("#v-listen")?.hidden,
    );
    expect(await page.evaluate(() => location.hash)).toBe("#listen");
    await page.context().close();
  }, 30_000);

  it("commits a field being edited before the next tab renders, and goes back to the start URL", async () => {
    const page = await open();
    await page.locator('.tabbar a[data-tab="deck"]').tap();
    await page.waitForFunction(() => location.hash === "#deck");
    await page.goBack();
    await page.waitForFunction(
      () => !document.querySelector<HTMLElement>("#v-cards")?.hidden,
    );
    expect(await shown(page, "deck")).toBe(false);

    await page.goto(`${url}#settings`);
    await page.waitForFunction(
      () => !document.querySelector<HTMLElement>("#v-settings")?.hidden,
    );
    await page.locator("#s-new").fill("3");
    await page.evaluate(() => {
      const w = window as unknown as { seen: string[] };
      // Runs after the app's pointerdown listener has shown Cards.
      addEventListener("pointerdown", () => {
        w.seen = [
          document.querySelector("#c-new")?.textContent ?? "",
          document.activeElement?.closest(".view")?.id ?? "",
        ];
      });
    });
    await page.locator('.tabbar a[data-tab="cards"]').tap();
    expect(
      await page.evaluate(() => (window as unknown as { seen: string[] }).seen),
    ).toEqual(["3", ""]);
    await page.context().close();
  }, 30_000);

  it("shows changes made while the Deck was hidden the next time it opens", async () => {
    const page = await open();
    const row = (id: string, part: string) =>
      page.locator(`#d-list [data-id="${id}"] ${part}`);
    const meta = () => page.locator("#d-meta").textContent();
    const openDeck = async () => {
      await page.locator('.tabbar a[data-tab="deck"]').tap();
      await page.waitForFunction(
        () => !document.querySelector<HTMLElement>("#v-deck")?.hidden,
      );
    };
    await openDeck();
    expect(await row("b-mo", ".row-st").textContent()).toBe("new");
    expect(await meta()).toMatch(/· 0 learned$/);

    // Graded in Cards.
    await page.locator('.tabbar a[data-tab="cards"]').tap();
    await page.waitForFunction(
      () => !document.querySelector<HTMLElement>("#v-cards")?.hidden,
    );
    expect(await page.locator("#fc .kr").textContent()).toBe("mo");
    await page.locator("#fc").tap();
    await page.locator('#grades button[data-g="3"]').tap();

    // Edited, hidden and studied elsewhere, merged in the way another tab's or a sync's are.
    await page.evaluate(() => {
      const now = Date.now();
      const merge = (col: string, recs: object) => {
        const key = `kreol.${col}`;
        const mine = JSON.parse(localStorage.getItem(key) || "{}");
        const newValue = JSON.stringify({ ...mine, ...recs });
        dispatchEvent(new StorageEvent("storage", { key, newValue }));
      };
      merge("cards", {
        "b-pa": { en: "not (edited)", updatedAt: now },
        "b-to": { hidden: true, updatedAt: now },
      });
      merge("srs", {
        "b-li": {
          ivl: 4,
          ease: 2.65,
          reps: 1,
          due: now + 4 * 864e5,
          updatedAt: now,
        },
      });
    });

    await openDeck();
    expect(await row("b-mo", ".row-st").textContent()).not.toBe("new");
    expect(await row("b-pa", ".row-en").textContent()).toBe("not (edited)");
    expect(await row("b-li", ".row-st").textContent()).toBe("4 d");
    expect(await page.locator('#d-list [data-id="b-to"]').count()).toBe(0);
    expect(await meta()).toMatch(/· 2 learned$/);
    await page.context().close();
  }, 30_000);
});

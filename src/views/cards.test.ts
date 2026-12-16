// Real taps in Chromium (Playwright) at iPhone size: the card and the grade buttons act on
// pointerdown, and the click that follows the tap must not act again. Skipped where
// Playwright's Chromium isn't installed (it is wherever `npm run perf` runs).
import { existsSync } from "node:fs";
import { type Browser, chromium, type Page } from "playwright-core";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const hasChromium = existsSync(chromium.executablePath());

describe.skipIf(!hasChromium)("cards on a real tap", () => {
  let server: ViteDevServer;
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    server = await createServer({
      server: { port: 0 },
      logLevel: "silent",
    });
    await server.listen();
    browser = await chromium.launch();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  beforeEach(async () => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    page = await ctx.newPage();
    await page.goto(server.resolvedUrls?.local[0] ?? "");
    await page.waitForSelector("#fc");
    // Records the card's state at the end of the tap's pointerdown dispatch (window, bubble
    // phase: after the app's own listener) and counts the clicks the tap produced.
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      w.clicks = 0;
      addEventListener("pointerdown", () => {
        const fc = document.querySelector("#fc");
        w.atDown = {
          flipped: !!fc?.classList.contains("flipped"),
          text: fc?.textContent,
        };
      });
      addEventListener("click", () => {
        w.clicks = (w.clicks as number) + 1;
      });
    });
  }, 30_000);

  const state = () =>
    page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const fc = document.querySelector("#fc");
      return {
        atDown: w.atDown as { flipped: boolean; text: string },
        clicks: w.clicks as number,
        flipped: !!fc?.classList.contains("flipped"),
        text: fc?.textContent,
        srs: Object.keys(JSON.parse(localStorage.getItem("kreol.srs") ?? "{}")),
      };
    });

  it("flips on pointerdown, and the tap's click doesn't flip it back", async () => {
    await page.locator("#fc").tap();
    const s = await state();
    expect(s.atDown.flipped).toBe(true);
    expect(s.clicks).toBe(1);
    expect(s.flipped).toBe(true);
    expect(await page.locator("#grades button").first().isVisible()).toBe(true);
  }, 30_000);

  it("grades once and shows the next card on pointerdown", async () => {
    await page.locator("#fc").tap();
    const before = (await state()).text;
    await page.locator('#grades button[data-g="3"]').tap();
    await page.waitForTimeout(300); // the review is saved after the next paint
    const s = await state();
    expect(s.atDown.text).not.toBe(before);
    expect(s.atDown.flipped).toBe(false);
    expect(s.clicks).toBe(2);
    expect(s.text).toBe(s.atDown.text);
    expect(s.flipped).toBe(false);
    expect(s.srs).toHaveLength(1);
  }, 30_000);

  it("undoes a flip when the touch turns into a scroll, and a second finger doesn't unguard the click", async () => {
    const flipped = await page.evaluate(() => {
      const fc = document.querySelector("#fc") as HTMLElement;
      const ev = (type: string, id: number, isPrimary = true) =>
        new PointerEvent(type, {
          bubbles: true,
          pointerId: id,
          pointerType: "touch",
          isPrimary,
        });
      const out: boolean[] = [];
      fc.dispatchEvent(ev("pointerdown", 7));
      out.push(fc.classList.contains("flipped"));
      fc.dispatchEvent(ev("pointercancel", 7));
      out.push(fc.classList.contains("flipped"));
      fc.dispatchEvent(ev("pointerdown", 8));
      fc.dispatchEvent(ev("pointerdown", 9, false));
      fc.dispatchEvent(ev("pointerup", 8));
      fc.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      out.push(fc.classList.contains("flipped"));
      return out;
    });
    expect(flipped).toEqual([true, false, true]);
  }, 30_000);
});

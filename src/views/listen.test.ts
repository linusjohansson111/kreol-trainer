// Listen as a play-only player, in Chromium (Playwright) at iPhone size against a mocked GitHub:
// only reviewed recordings are listed, launching clears stale downloads, the word being said
// carries the current-word state, French words are styled, and a tap swaps a word for its
// English. Skipped where Playwright's Chromium isn't installed.
import { existsSync, readFileSync } from "node:fs";
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Page,
  type Route,
} from "playwright-core";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const hasChromium = existsSync(chromium.executablePath());
const audio = readFileSync("public/audio/b-to-pe-vini-manze.m4a");

const ID = "sc-2026-12-10-enket";
const base = {
  source: "soundcloud",
  date: "2026-12-10",
  durationSec: 1.5,
  credit: "Radio One Maurice, Enquête en Direct (SoundCloud)",
};
const entry = (id: string, status?: string) => ({
  ...base,
  id,
  title: `Item ${id}`,
  audio: `${id}.m4a`,
  bytes: audio.length,
  transcript: `${id}.lines.json`,
  ...(status ? { status } : {}),
});
/** Each word's span, keyed as the player keys it ("line:word"). */
const WORDS: Record<string, [number, number]> = {
  "0:0": [0, 0.2],
  "0:1": [0.2, 0.35],
  "0:2": [0.4, 0.7],
  "1:0": [0.8, 1.4],
};
const files: Record<string, string | Buffer> = {
  "index.json": JSON.stringify({
    version: 1,
    items: [
      entry("no-status"),
      entry("rec", "recorded"),
      entry("filt", "filtered"),
      entry("rej", "rejected"),
      { ...entry(ID, "reviewed"), title: "Enquête en Direct: to pe vini?" },
    ],
  }),
  [`${ID}.lines.json`]: JSON.stringify({
    version: 2,
    lines: [
      {
        t0: 0,
        t1: 0.7,
        words: [
          { t0: 0, t1: 0.2, w: "To", en: "you" },
          { t0: 0.2, t1: 0.35, w: "pe", en: "(-ing)" },
          { t0: 0.4, t1: 0.7, w: "vini", en: "come" },
        ],
      },
      {
        t0: 0.8,
        t1: 1.5,
        words: [{ t0: 0.8, t1: 1.4, w: "manger", fr: true, en: "to eat" }],
      },
    ],
  }),
  [`${ID}.m4a`]: audio,
};

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
};
async function github(route: Route) {
  const req = route.request();
  if (req.method() === "OPTIONS")
    return route.fulfill({ status: 204, headers: cors });
  const url = new URL(req.url());
  if (url.host === "gist.githubusercontent.com") {
    const name = url.pathname.split("/")[4];
    const body = url.pathname.startsWith("/me/media/") ? files[name] : null;
    return body == null
      ? route.fulfill({ status: 404, headers: cors })
      : route.fulfill({ status: 200, headers: cors, body });
  }
  // The gist list (the media gist only); sync writes are accepted and ignored.
  const gist = {
    id: "media",
    description: "Kreol trainer media",
    owner: { login: "me" },
    files: {},
  };
  return route.fulfill({
    status: 200,
    headers: { ...cors, "content-type": "application/json" },
    body: JSON.stringify(req.method() === "GET" ? [gist] : gist),
  });
}

describe.skipIf(!hasChromium)("Listen, play-only", () => {
  let server: ViteDevServer;
  let browser: Browser;
  let ctx: BrowserContext;
  let page: Page;
  let url: string;

  beforeAll(async () => {
    server = await createServer({ server: { port: 0 }, logLevel: "silent" });
    await server.listen();
    url = server.resolvedUrls?.local[0] ?? "";
    browser = await chromium.launch();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  beforeEach(async () => {
    await ctx?.close();
    ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    await ctx.route(
      /^https:\/\/(api\.github\.com|gist\.githubusercontent\.com)\//,
      github,
    );
    page = await ctx.newPage();
  }, 30_000);

  /** The device's stored downloads, per store ("files" is null once it's gone). */
  const stored = () =>
    page.evaluate(
      () =>
        new Promise<Record<string, string[] | null>>((resolve) => {
          const req = indexedDB.open("kreol-media");
          req.onsuccess = () => {
            const db = req.result;
            const out: Record<string, string[] | null> = {};
            const names = ["files", "library", "transcripts"];
            let left = names.length;
            for (const n of names) {
              if (!db.objectStoreNames.contains(n)) {
                out[n] = null;
                if (!--left) resolve(out);
                continue;
              }
              const r = db.transaction(n).objectStore(n).getAllKeys();
              r.onsuccess = () => {
                out[n] = r.result.map(String).sort();
                if (!--left) {
                  db.close();
                  resolve(out);
                }
              };
            }
          };
        }),
    );

  it("clears, on launch, own recordings and downloads that aren't listed or whose bytes changed", async () => {
    // Seed the device as an older build left it: an own recording, and three downloads.
    await page.goto(`${url}icon.svg`);
    await page.evaluate(
      async ({ keep, changed }) => {
        localStorage.setItem(
          "kreol.library",
          JSON.stringify({
            gist: { owner: "me", id: "media" },
            items: [
              { ...keep, status: "reviewed" },
              { ...changed, status: "reviewed", bytes: changed.bytes + 1 },
            ],
          }),
        );
        const db = await new Promise<IDBDatabase>((resolve) => {
          const req = indexedDB.open("kreol-media", 2);
          req.onupgradeneeded = () => {
            for (const s of ["files", "library", "transcripts"])
              req.result.createObjectStore(s);
          };
          req.onsuccess = () => resolve(req.result);
        });
        const put = (store: string, id: string, v: unknown) =>
          new Promise((resolve) => {
            const t = db.transaction(store, "readwrite");
            t.objectStore(store).put(v, id);
            t.oncomplete = resolve;
          });
        const blob = new Blob([new Uint8Array([1, 2, 3])]);
        await put("files", "c1", blob);
        for (const it of [keep, changed, { ...keep, id: "gone" }]) {
          await put("library", it.id, blob);
          await put("transcripts", it.id, {
            file: it.transcript,
            bytes: it.bytes,
            lines: [],
          });
        }
        db.close();
      },
      { keep: entry("keep"), changed: entry("changed") },
    );
    // Launch on Cards with no token: the clean-up works from the saved list alone.
    await page.goto(url);
    await page.waitForSelector("#fc");
    await expect
      .poll(stored, { timeout: 10_000 })
      .toEqual({ files: null, library: ["keep"], transcripts: ["keep"] });
  }, 30_000);

  it("lists only the reviewed item and plays it word by word, with no way to edit", async () => {
    await ctx.addInitScript(() =>
      localStorage.setItem("kreol.device", JSON.stringify({ token: "tok" })),
    );
    await page.goto(`${url}#listen`);
    await page.locator(`#l-items [data-lib="${ID}"]`).waitFor();
    const ids = await page
      .locator("#l-items > li")
      .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.lib));
    expect(ids).toEqual([ID]);

    await page.locator(`#l-items [data-lib="${ID}"] [data-lopen]`).tap();
    await page.locator("#l-player").waitFor({ state: "visible" });
    await page.waitForFunction(() => {
      const v = document.querySelector<HTMLVideoElement>("#l-vid");
      return !!v && v.readyState >= 1;
    });

    // No file input, text input, textarea, add button, line editor or sync control.
    const controls = await page.evaluate(() => {
      const v = document.querySelector("#v-listen") as HTMLElement;
      return {
        inputs: [...v.querySelectorAll("input")].map((i) => i.type),
        textareas: v.querySelectorAll("textarea").length,
        editable: v.querySelectorAll("[contenteditable]").length,
        buttons: [...v.querySelectorAll("button")]
          .map((b) => (b.getAttribute("aria-label") || b.textContent)?.trim())
          .filter((t) =>
            /\b(add|edit|sync|mark|card|meaning|srt)\b/i.test(t ?? ""),
          ),
        selects: v.querySelectorAll("select").length,
        wordbar: !!document.querySelector("#wordbar"),
      };
    });
    expect(controls).toEqual({
      inputs: ["range"],
      textareas: 0,
      editable: 0,
      buttons: [],
      selects: 0,
      wordbar: false,
    });

    // The word under the playhead carries the current-word state, in the stage and transcript.
    const nowAt = (t: number) =>
      page.evaluate(async (t) => {
        const v = document.querySelector("#l-vid") as HTMLVideoElement;
        v.pause();
        await new Promise((r) => {
          v.addEventListener("timeupdate", r, { once: true });
          v.currentTime = t;
        });
        return [...document.querySelectorAll<HTMLElement>("#v-listen .w.now")]
          .map((e) => e.dataset.k)
          .join(",");
      }, t);
    for (const [k, [t0, t1]] of Object.entries(WORDS))
      expect(await nowAt((t0 + t1) / 2)).toBe(`${k},${k}`);
    expect(await nowAt(0.37)).toBe("");
    expect(await nowAt(0.75)).toBe("");

    // A French word shows its French spelling in the French style.
    const fr = page.locator('#l-trans .w[data-k="1:0"]');
    const style = () =>
      fr.evaluate((e) => {
        const s = getComputedStyle(e);
        return {
          text: e.textContent,
          lang: e.getAttribute("lang"),
          color: s.color,
          it: s.fontStyle,
        };
      });
    // (Polled: a word's colour fades over 160 ms.)
    await expect.poll(style).toEqual({
      text: "manger",
      lang: "fr",
      color: "rgb(161, 85, 0)",
      it: "italic",
    });
    await expect
      .poll(() =>
        page
          .locator('#l-trans .w[data-k="0:0"]')
          .evaluate((e) => getComputedStyle(e).color),
      )
      .toBe("rgb(17, 19, 24)");

    // Tapping any word shows its English in the translation style; a second tap restores it.
    await fr.tap();
    expect(
      await fr.evaluate((e) => [
        e.textContent,
        e.getAttribute("lang"),
        e.className,
      ]),
    ).toEqual(["to eat", "en", "w fr tr"]);
    await expect
      .poll(() => fr.evaluate((e) => getComputedStyle(e).color))
      .toBe("rgb(42, 99, 240)");
    await fr.tap();
    expect(await style()).toMatchObject({ text: "manger", lang: "fr" });
  }, 60_000);
});

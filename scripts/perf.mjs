// Responsiveness benchmark. Serves dist/ with `vite preview` and drives it with Playwright's
// Chromium at iPhone size, CPU throttled (default 4x, to approximate a phone). Every interaction
// is a real tap. Per interaction it reports the median of:
//   readyMs:   from the tap's first pointerdown until the DOM shows the result and layout is
//              done (JS + style + layout, no waiting for vsync), i.e. the next frame can paint it;
//   settledMs: until every animation it started has finished (when the content is fully shown).
// Run `npm run build` first. Usage: npm run perf [-- --cpu 4 --runs 7]
import { createServer } from "node:net";
import { chromium } from "playwright-core";
import { preview } from "vite";

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const CPU = arg("cpu", 4);
const RUNS = arg("runs", 7);
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const r1 = (v) => Math.round(v * 10) / 10;

// A free port, so parallel feature worktrees can benchmark at the same time.
const port = await new Promise((resolve) => {
  const s = createServer().listen(0, () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});
const server = await preview({
  preview: { port, strictPort: true },
  logLevel: "silent",
});
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  args: ["--autoplay-policy=no-user-gesture-required"],
});
try {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    hasTouch: true,
  });
  await ctx.addInitScript(() => {
    const w = window;
    // Startup: navigation start -> first card in the DOM, laid out.
    new MutationObserver((_, mo) => {
      if (document.querySelector("#c-box .card")) {
        document.body.getBoundingClientRect();
        w.__startup = performance.now();
        mo.disconnect();
      }
    }).observe(document, { childList: true, subtree: true });
    // Interactions: arm, then the first pointerdown/touchstart sets t0; when `__done()` turns
    // true after a DOM change, layout is forced and t1 recorded; t2 once animations finish.
    for (const t of ["pointerdown", "touchstart"])
      addEventListener(
        t,
        () => {
          if (!w.__arm) return;
          w.__arm = false;
          w.__t0 = performance.now();
        },
        { capture: true },
      );
    const check = () => {
      if (w.__t0 == null || w.__t1 != null || !w.__done?.()) return;
      document.body.getBoundingClientRect();
      w.__t1 = performance.now();
      const end = () => {
        w.__t2 = performance.now();
      };
      Promise.all(document.getAnimations().map((a) => a.finished)).then(
        end,
        end,
      );
    };
    addEventListener("DOMContentLoaded", () =>
      new MutationObserver(check).observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      }),
    );
    // Predicates for "the tap's result is in the DOM", picked by name per tap.
    const shown = (v) => () => !document.querySelector(`#v-${v}`)?.hidden;
    w.__preds = {
      deck: shown("deck"),
      settings: shown("settings"),
      listen: shown("listen"),
      cards: shown("cards"),
      flip: () =>
        !!document.querySelector("#fc")?.classList.contains("flipped"),
      grade: () =>
        (document.querySelector("#fc")?.textContent ?? "") !== w.__prev,
      never: () => false,
    };
    // Audio: first start of a media element or a Web Audio source after the tap.
    const audioMark = () => {
      if (w.__t0 != null && w.__ta == null) w.__ta = performance.now();
    };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      this.addEventListener("playing", audioMark, { once: true });
      return play.call(this);
    };
    if (w.AudioBufferSourceNode) {
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...a) {
        audioMark();
        return start.apply(this, a);
      };
    }
  });
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500); // service worker installs and precaches
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });

  const startup = [];
  for (let i = 0; i < 3; i++) {
    await page.reload();
    await page.waitForFunction(() => window.__startup != null);
    startup.push(await page.evaluate(() => window.__startup));
  }

  // One tap, timed.
  const tap = async (selector, done) => {
    await page.evaluate((name) => {
      window.__prev = document.querySelector("#fc")?.textContent ?? "";
      Object.assign(window, {
        __t0: null,
        __t1: null,
        __t2: null,
        __ta: null,
        __done: window.__preds[name],
        __arm: true,
      });
    }, done);
    await page.locator(selector).first().tap();
    await page
      .waitForFunction(() => window.__t2 != null, null, { timeout: 5000 })
      .catch(() => {});
    const [t0, t1, t2] = await page.evaluate(() => [
      window.__t0,
      window.__t1,
      window.__t2,
    ]);
    await page.waitForTimeout(150);
    return t1 == null
      ? { ready: 5000, settled: 5000 }
      : { ready: t1 - t0, settled: (t2 ?? t1) - t0 };
  };
  const out = {};
  const add = (k, v) => {
    out[k] ??= { ready: [], settled: [] };
    out[k].ready.push(v.ready);
    out[k].settled.push(v.settled);
  };
  const go = async (v) => {
    await page.evaluate((v) => {
      location.hash = v;
    }, v);
    await page.waitForFunction(
      (v) => !document.querySelector(`#v-${v}`).hidden,
      v,
    );
    await page.waitForTimeout(150);
  };

  for (let i = 0; i < RUNS; i++) {
    await go("cards");
    add("tab:deck", await tap('.tabbar a[data-tab="deck"]', "deck"));
    add("tab:settings", await tap('#v-deck a[href="#settings"]', "settings"));
    add("tab:listen", await tap('.tabbar a[data-tab="listen"]', "listen"));
    add("tab:cards", await tap('.tabbar a[data-tab="cards"]', "cards"));
    add("card:flip", await tap("#fc", "flip"));
    add("card:grade", await tap('#grades button[data-g="3"]', "grade"));
  }

  await go("deck");
  const search = [];
  for (const q of ["m", "ma", "man", "manz", "", "b", "bo", ""]) {
    search.push(
      await page.evaluate((q) => {
        const i = document.querySelector("#d-q");
        const t0 = performance.now();
        i.value = q;
        i.dispatchEvent(new Event("input", { bubbles: true }));
        document.body.getBoundingClientRect();
        return performance.now() - t0;
      }, q),
    );
    await page.waitForTimeout(60);
  }

  const audio = async (selector) => {
    const ms = [];
    for (let i = 0; i < RUNS; i++) {
      await page.evaluate(() => {
        Object.assign(window, {
          __t0: null,
          __ta: null,
          __arm: true,
          __done: window.__preds.never,
        });
      });
      await page.locator(selector).first().tap();
      await page
        .waitForFunction(() => window.__ta != null, null, { timeout: 5000 })
        .catch(() => {});
      ms.push(
        await page.evaluate(() =>
          window.__ta == null ? 5000 : window.__ta - window.__t0,
        ),
      );
      await page.waitForTimeout(700);
    }
    return ms;
  };
  const deckAudio = await audio("#d-list [data-say]:not(.pending)");
  await go("cards");
  const cardAudio = await audio("#c-box [data-say]:not(.pending)");

  console.log(
    JSON.stringify(
      {
        cpuThrottle: CPU,
        startupMs: r1(median(startup)),
        interactions: Object.fromEntries(
          Object.entries(out).map(([k, v]) => [
            k,
            { readyMs: r1(median(v.ready)), settledMs: r1(median(v.settled)) },
          ]),
        ),
        deckSearchKeystrokeMs: r1(median(search)),
        tapToAudioMs: {
          card: r1(median(cardAudio)),
          deckRow: r1(median(deckAudio)),
        },
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
  await server.close();
}

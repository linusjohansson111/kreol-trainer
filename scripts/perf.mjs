// Responsiveness benchmark: builds nothing, serves dist/ with `vite preview`, drives it with
// Playwright's Chromium at iPhone size with the CPU throttled (default 4x, to approximate a
// phone), and prints median latencies in ms as JSON. Run `npm run build` first.
// Usage: npm run perf [-- --cpu 4 --runs 7]
import { chromium } from "playwright-core";
import { preview } from "vite";

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const CPU = arg("cpu", 4);
const RUNS = arg("runs", 7);
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

const server = await preview({
  preview: { port: 4174, strictPort: true },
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
  // Instrument: first pointerdown/touchstart of a tap -> first audio start (media element or Web Audio).
  await ctx.addInitScript(() => {
    const w = window;
    const mark = () => {
      if (w.__t0 != null && w.__t1 == null) w.__t1 = performance.now();
    };
    for (const t of ["pointerdown", "touchstart"])
      addEventListener(
        t,
        () => {
          if (w.__arm) {
            w.__arm = false;
            w.__t0 = performance.now();
            w.__t1 = null;
          }
        },
        { capture: true },
      );
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      this.addEventListener("playing", mark, { once: true });
      return play.call(this);
    };
    if (w.AudioBufferSourceNode) {
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...a) {
        mark();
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
    const t0 = Date.now();
    await page.reload();
    await page.locator("#c-box .card, #c-box h2").first().waitFor();
    startup.push(Date.now() - t0);
  }

  const frames = () =>
    new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const tabs = {};
  for (let i = 0; i < RUNS; i++)
    for (const h of ["deck", "listen", "settings", "cards"]) {
      const ms = await page.evaluate(async (h) => {
        const t0 = performance.now();
        location.hash = h;
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );
        return performance.now() - t0;
      }, h);
      tabs[h] = [...(tabs[h] ?? []), ms];
    }

  await page.evaluate(() => {
    location.hash = "deck";
  });
  await page.evaluate(frames);
  const search = [];
  for (const q of ["m", "ma", "man", "manz", ""]) {
    search.push(
      await page.evaluate(async (q) => {
        const i = document.querySelector("#d-q");
        const t0 = performance.now();
        i.value = q;
        i.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );
        return performance.now() - t0;
      }, q),
    );
  }

  const audio = async (selector) => {
    const out = [];
    for (let i = 0; i < RUNS; i++) {
      await page.evaluate(() => {
        window.__arm = true;
        window.__t0 = null;
        window.__t1 = null;
      });
      await page.locator(selector).first().tap();
      await page
        .waitForFunction(() => window.__t1 != null, null, { timeout: 5000 })
        .catch(() => {});
      out.push(
        await page.evaluate(() =>
          window.__t1 == null ? 5000 : window.__t1 - window.__t0,
        ),
      );
      await page.waitForTimeout(700);
    }
    return out;
  };
  await page.evaluate(() => {
    location.hash = "deck";
  });
  await page.evaluate(frames);
  const deckAudio = await audio("#d-list [data-say]:not(.pending)");
  await page.evaluate(() => {
    location.hash = "cards";
  });
  await page.evaluate(frames);
  const cardAudio = await audio("#c-box [data-say]:not(.pending)");

  const r = (a) => Math.round(median(a) * 10) / 10;
  console.log(
    JSON.stringify(
      {
        cpuThrottle: CPU,
        startupMs: r(startup),
        tabSwitchMs: Object.fromEntries(
          Object.entries(tabs).map(([k, v]) => [k, r(v)]),
        ),
        deckSearchKeystrokeMs: r(search),
        tapToAudioMs: { card: r(cardAudio), deckRow: r(deckAudio) },
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
  await server.close();
}

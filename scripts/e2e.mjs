// End-to-end check of Listen's Library. Builds the app into a temporary folder, serves it with
// `vite preview` and drives it with Playwright's Chromium at iPhone size. GitHub's gists API and
// the gist raw host are mocked with a synthetic fixture (a deck clip as the recording, with a
// version 2 transcript), so no real media is involved. Usage: npm run e2e
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { build, preview } from "vite";

const SYNC_FILE = "kreol-trainer-sync.json";
const audio = readFileSync("public/audio/b-to-pe-vini-manze.m4a");
const ID = "sc-2026-12-10-enket";
const CREDIT = "Radio One Maurice, Enquête en Direct (SoundCloud)";
const item = (id, status, over = {}) => ({
  id,
  title: `Item ${id}`,
  source: "soundcloud",
  date: "2026-12-10",
  durationSec: 1.5,
  audio: `${id}.m4a`,
  bytes: audio.length,
  transcript: `${id}.lines.json`,
  credit: CREDIT,
  ...(status ? { status } : {}),
  ...over,
});
const files = {
  "index.json": JSON.stringify({
    version: 1,
    items: [
      item(ID, "reviewed", {
        title: "Enquête en Direct: to pe vini manze?",
        futureField: { anything: true },
      }),
      // Never listed: not reviewed.
      item("sc-no-status", undefined, { transcriptKind: "machine-draft" }),
      item("sc-recorded", "recorded"),
      item("sc-filtered", "filtered", { draft: "sc-filtered.draft.json" }),
      item("allo-2026-12-14", "rejected", { source: "allo-maurice" }),
      { id: "broken", title: "No source", date: "2026-12-15" },
      "not an item",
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
/** Each word's span, keyed as the player keys it ("line:word"). */
const WORDS = {
  "0:0": [0, 0.2],
  "0:1": [0.2, 0.35],
  "0:2": [0.4, 0.7],
  "1:0": [0.8, 1.4],
};

// The mocked GitHub: the media gist, plus the sync gist once the app creates it.
const gists = {
  media: {
    description: "Kreol trainer media",
    files: Object.fromEntries(Object.keys(files).map((f) => [f, ""])),
  },
};
let offline = false;
const calls = [];
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PATCH",
};
const view = (id) => ({
  id,
  description: gists[id].description,
  owner: { login: "me" },
  files: Object.fromEntries(
    Object.entries(gists[id].files).map(([f, content]) => [
      f,
      { filename: f, content },
    ]),
  ),
});
async function github(route) {
  const req = route.request();
  if (offline) return route.abort("internetdisconnected");
  if (req.method() === "OPTIONS")
    return route.fulfill({ status: 204, headers: cors });
  const url = new URL(req.url());
  calls.push(`${req.method()} ${url.host}${url.pathname}`);
  const json = (body, status = 200) =>
    route.fulfill({
      status,
      headers: { ...cors, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  if (url.host === "gist.githubusercontent.com") {
    const [, owner, id, , name] = url.pathname.split("/");
    const body = owner === "me" && id === "media" ? files[name] : undefined;
    if (body == null) return route.fulfill({ status: 404, headers: cors });
    return route.fulfill({ status: 200, headers: cors, body });
  }
  if (req.headers().authorization !== "Bearer tok") return json({}, 401);
  if (url.pathname === "/gists" && req.method() === "GET")
    return json(Object.keys(gists).map(view));
  if (url.pathname === "/gists" && req.method() === "POST") {
    const body = req.postDataJSON();
    gists.sync = {
      description: body.description,
      files: { [SYNC_FILE]: body.files[SYNC_FILE].content },
    };
    return json(view("sync"), 201);
  }
  const id = url.pathname.split("/")[2];
  if (!gists[id]) return json({}, 404);
  if (req.method() === "PATCH")
    gists[id].files[SYNC_FILE] = req.postDataJSON().files[SYNC_FILE].content;
  return json(view(id));
}

// SHOTS=<folder> saves screenshots of the list and the player.
const shot = (page, name) =>
  process.env.SHOTS
    ? page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) })
    : null;

function check(ok, what) {
  if (!ok) throw new Error(`FAIL: ${what}`);
  console.log(`ok - ${what}`);
}

const port = await new Promise((resolve) => {
  const s = createServer().listen(0, () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});
const out = mkdtempSync(join(tmpdir(), "kreol-e2e-"));
await build({ logLevel: "silent", build: { outDir: out, emptyOutDir: true } });
const server = await preview({
  build: { outDir: out },
  preview: { port, strictPort: true },
  logLevel: "silent",
});
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    hasTouch: true,
  });
  await ctx.addInitScript(() => {
    if (!localStorage.getItem("kreol.device"))
      localStorage.setItem("kreol.device", JSON.stringify({ token: "tok" }));
  });
  await ctx.route(
    /^https:\/\/(api\.github\.com|gist\.githubusercontent\.com)\//,
    github,
  );
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  const rows = () => page.locator("#l-items > li");
  const row = (id) => page.locator(`#l-items [data-lib="${id}"]`);
  const playsFor = async (what) => {
    await page.locator("#l-play").tap();
    const played = await page
      .waitForFunction(
        () => {
          const v = document.querySelector("#l-vid");
          return v.currentTime > 0.3 || v.ended;
        },
        null,
        { timeout: 8000 },
      )
      .then(
        () => true,
        () => false,
      );
    check(played, `${what}: the recording plays`);
  };

  await page.goto(`${url}#listen`);
  await row(ID).waitFor();
  check(
    JSON.stringify(
      await rows().evaluateAll((els) => els.map((e) => e.dataset.lib)),
    ) === JSON.stringify([ID]),
    "the Library lists only the reviewed recording",
  );
  const listText = await page.locator("#l-items").innerText();
  check(listText.includes(CREDIT), "the list shows the credit");
  check(!listText.includes("Machine draft"), "no machine-draft labels");
  await shot(page, "library");

  await row(ID).locator("[data-lopen]").tap();
  await page.locator("#l-player").waitFor({ state: "visible" });
  check(
    (await page.locator("#l-title").innerText()).includes("to pe vini manze"),
    "tapping an item downloads it and opens the player",
  );
  check(
    (await page.locator("#l-info").innerText()).includes(CREDIT),
    "the player shows the credit",
  );
  check(
    (await page.locator("#l-trans .line").count()) === 2,
    "the transcript is shown",
  );
  check(
    (await page
      .locator("#v-listen")
      .locator(
        'input:not([type="range"]), textarea, select, [contenteditable], #l-add, #l-bsync, #l-bedit, .sync-panel',
      )
      .count()) === 0 && (await page.locator("#wordbar").count()) === 0,
    "nothing to type, add, edit or sync",
  );

  // While it plays, the word being said is highlighted in sync.
  await page.locator("#l-play").tap();
  const seen = await page
    .waitForFunction(
      () => {
        const v = document.querySelector("#l-vid");
        const k = document.querySelector("#l-stage .w.now")?.dataset.k;
        return k && v.currentTime > 0.1 ? { k, ct: v.currentTime } : null;
      },
      null,
      { timeout: 8000, polling: "raf" },
    )
    .then(
      (h) => h.jsonValue(),
      () => null,
    );
  const span = seen && WORDS[seen.k];
  check(
    !!span && seen.ct >= span[0] - 0.05 && seen.ct < span[1] + 0.1,
    `one word highlighted in sync while playing (${seen ? `${seen.k} at ${seen.ct.toFixed(2)} s` : "none"})`,
  );
  await page.waitForFunction(
    () => document.querySelector("#l-vid").ended,
    null,
    { timeout: 8000 },
  );
  check(true, "online: the recording plays to the end");

  // Paused inside "vini": exactly that word is current, in the stage and the transcript.
  await page.evaluate(async () => {
    const v = document.querySelector("#l-vid");
    await new Promise((r) => {
      v.addEventListener("timeupdate", r, { once: true });
      v.currentTime = 0.55;
    });
  });
  check(
    JSON.stringify(
      await page
        .locator("#v-listen .w.now")
        .evaluateAll((els) => els.map((e) => e.dataset.k)),
    ) === JSON.stringify(["0:2", "0:2"]),
    "the word under the playhead carries the current-word state",
  );

  const fr = page.locator('#l-trans .w[data-k="1:0"]');
  await page.waitForTimeout(300); // colours fade over 160 ms
  const frStyle = await fr.evaluate((e) => {
    const s = getComputedStyle(e);
    return [e.textContent, e.lang, s.color, s.fontStyle].join("|");
  });
  check(
    frStyle === "manger|fr|rgb(161, 85, 0)|italic",
    `a French word shows its French spelling in the French colour (${frStyle})`,
  );
  await shot(page, "player");

  await fr.tap();
  await page.waitForTimeout(300);
  const trStyle = await fr.evaluate((e) =>
    [e.textContent, e.lang, getComputedStyle(e).color].join("|"),
  );
  check(
    trStyle === "to eat|en|rgb(42, 99, 240)",
    `a tapped word shows its English in the translation colour (${trStyle})`,
  );
  await shot(page, "translated");
  await fr.tap();
  check((await fr.innerText()) === "manger", "a second tap restores the word");
  check(
    !(
      await page.evaluate(() => localStorage.getItem("kreol.clips") ?? "")
    ).includes(ID),
    "playing writes nothing to the clips collection",
  );

  await page.locator("#l-back").tap();
  await shot(page, "downloaded");
  check(
    (await row(ID).innerText()).includes("On this device"),
    "the row says it's on the device",
  );

  // Offline: the service worker serves the app, IndexedDB the recording.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
    timeout: 15000,
  });
  offline = true;
  await ctx.setOffline(true);
  await page.reload();
  await row(ID).waitFor();
  check(
    (await page.locator("#l-lstatus").innerText()).includes("Offline"),
    "offline, the saved list shows",
  );
  await row(ID).locator("[data-lopen]").tap();
  await page.locator("#l-player").waitFor({ state: "visible" });
  await playsFor("offline after a reload");
  check(
    (await page.locator("#l-trans .line").count()) === 2,
    "offline, the transcript is shown",
  );

  // The recording was published again (its bytes changed): the next launch drops the old download.
  offline = false;
  await ctx.setOffline(false);
  const index = JSON.parse(files["index.json"]);
  index.items[0].bytes += 1;
  files["index.json"] = JSON.stringify(index);
  await page.reload();
  await page
    .locator(`#l-items [data-lib="${ID}"] .lib-state`, {
      hasText: "to download",
    })
    .waitFor({ timeout: 8000 });
  const kept = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open("kreol-media");
        req.onsuccess = () => {
          const r = req.result
            .transaction("library")
            .objectStore("library")
            .getAllKeys();
          r.onsuccess = () => resolve(r.result);
        };
      }),
  );
  check(
    kept.length === 0,
    "a download whose bytes changed is deleted on launch",
  );

  check(
    calls.includes("GET api.github.com/gists"),
    "the media gist was found by listing gists",
  );
  check(
    calls.some((c) => c.startsWith("POST api.github.com/gists")) ||
      calls.some((c) => c.includes("/gists/sync")),
    "sync ran",
  );
  check(
    !calls.some((c) => c.includes("api.github.com/gists/media")),
    "the media gist is never read through /gists/<id>",
  );
  check(errors.length === 0, `no page errors ${errors.join("; ")}`);
} finally {
  await browser.close();
  await server.close();
  rmSync(out, { recursive: true, force: true });
}

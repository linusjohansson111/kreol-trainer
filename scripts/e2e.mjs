// End-to-end check of Listen's Library. Builds the app into a temporary folder, serves it with
// `vite preview` and drives it with Playwright's Chromium at iPhone size. GitHub's gists API and
// the gist raw host are mocked with a synthetic fixture (a deck clip as the recording), so no
// real media is involved. Usage: npm run e2e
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
const files = {
  "index.json": JSON.stringify({
    version: 1,
    items: [
      {
        id: ID,
        title: "Enquête en Direct: to pe vini manze?",
        source: "soundcloud",
        date: "2026-12-10",
        durationSec: 1.5,
        audio: `${ID}.m4a`,
        bytes: audio.length,
        transcript: `${ID}.lines.json`,
        transcriptKind: "machine-draft",
        credit: CREDIT,
        futureField: { anything: true },
      },
      {
        id: "pd-0001",
        title: "Spoken Morisien: market",
        source: "paradisec",
        date: "2003-05-17",
        durationSec: 600,
        audio: "pd-0001.m4a",
        bytes: 1800000,
        transcript: "pd-0001.lines.json",
        transcriptKind: "human",
        credit: "Spoken Morisien Corpus (PARADISEC)",
      },
      {
        id: "allo-2026-12-14",
        title: "Allô Maurice, 14 Dec",
        source: "allo-maurice",
        date: "2026-12-14",
        durationSec: 10800,
        audio: "allo-2026-12-14.m4a",
        bytes: 32400000,
        transcript: null,
        transcriptKind: null,
        credit: "Radio Plus, Allô Maurice (live recording)",
      },
      { id: "broken", title: "No source", date: "2026-12-15" },
      "not an item",
    ],
  }),
  [`${ID}.lines.json`]: JSON.stringify({
    lines: [
      { t0: 0, t1: 0.7, text: "To pe vini" },
      { t0: 0.7, t1: null, text: "manze?" },
    ],
  }),
  [`${ID}.m4a`]: audio,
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
  await rows().nth(2).waitFor();
  check((await rows().count()) === 3, "the Library skips the bad items");
  check(
    JSON.stringify(
      await rows().evaluateAll((els) => els.map((e) => e.dataset.lib)),
    ) === JSON.stringify(["allo-2026-12-14", ID, "pd-0001"]),
    "newest first",
  );
  const listText = await page.locator("#l-items").innerText();
  for (const t of [
    "Machine draft, unverified",
    "Human transcript",
    "No transcript yet",
    CREDIT,
    "Spoken Morisien Corpus (PARADISEC)",
  ])
    check(listText.includes(t), `the list shows “${t}”`);
  await shot(page, "library");
  await page.locator('#l-filter [data-src="paradisec"]').tap();
  check((await rows().count()) === 1, "the source filter narrows the list");
  await page.locator('#l-filter [data-src="all"]').tap();

  await row(ID).locator("[data-lopen]").tap();
  await page.locator("#l-player").waitFor({ state: "visible" });
  check(
    (await page.locator("#l-title").innerText()).includes("to pe vini manze"),
    "tapping an item downloads it and opens the player",
  );
  const info = await page.locator("#l-info").innerText();
  check(
    info.includes("Machine draft, unverified") && info.includes(CREDIT),
    "the player shows the label and credit",
  );
  check(
    (await page.locator("#l-trans .line").count()) === 2,
    "the transcript is shown",
  );
  await playsFor("online");
  await shot(page, "player");

  await page.locator("#l-trans .w", { hasText: "manze" }).tap();
  await page.locator("#wordbar").waitFor({ state: "visible" });
  check(
    (await page.locator("#wordbar .wb-mean").innerText()) === "to eat",
    "tap-to-translate works on Library transcripts",
  );
  await page.locator("#wordbar [data-bx]").tap();
  check(
    !(
      (await page.evaluate(() => localStorage.getItem("kreol.clips"))) ?? ""
    ).includes("To pe vini"),
    "opening it puts no lines in the clips collection",
  );

  // Fixing one line's text keeps only that line, times intact, as the synced edit.
  await page.locator("#l-bedit").tap();
  await page.locator("#sheet .ex").first().fill("To pe vini la");
  await page.locator("#e-save").tap();
  const rec = await page.evaluate(
    (id) =>
      JSON.parse(localStorage.getItem("kreol.clips") ?? "{}")[`lib:${id}`],
    ID,
  );
  check(
    JSON.stringify(rec?.hunks) ===
      JSON.stringify([[0, 1, [{ t0: 0, t1: 0.7, text: "To pe vini la" }]]]),
    "an edit to one line stores just that line",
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
  await rows().nth(2).waitFor();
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
  check(
    (await page.locator("#l-trans").innerText()).includes("To pe vini la"),
    "offline, the user's edit is applied",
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

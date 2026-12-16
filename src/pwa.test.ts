// Builds the app into a temporary folder and checks what an installed, offline iPhone needs:
// the web app manifest and icons, a relative service worker registration, and a precache
// that holds every built file, card clips included.
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const out = mkdtempSync(join(tmpdir(), "kreol-pwa-"));
const read = (f: string) => readFileSync(join(out, f), "utf8");

function files(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => relative(out, join(d.parentPath, d.name)));
}

/** Width and height from a PNG's IHDR chunk. */
function pngSize(f: string): [number, number] {
  const b = readFileSync(join(out, f));
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

let precache: string[] = [];

beforeAll(async () => {
  await build({
    logLevel: "silent",
    build: { outDir: out, emptyOutDir: true },
  });
  precache = [...read("sw.js").matchAll(/"url":"([^"]+)"/g)].map((m) => m[1]);
}, 120_000);

afterAll(() => rmSync(out, { recursive: true, force: true }));

describe("web app manifest", () => {
  it("installs standalone with relative start_url and scope", () => {
    const m = JSON.parse(read("manifest.webmanifest"));
    expect(m).toMatchObject({
      name: "Kreol Morisien trainer",
      short_name: "Kreol",
      display: "standalone",
      start_url: "./",
      scope: "./",
    });
  });

  it("has 192, 512 and maskable PNG icons that exist", () => {
    const icons: { src: string; sizes: string; purpose?: string }[] =
      JSON.parse(read("manifest.webmanifest")).icons;
    for (const size of ["192x192", "512x512"]) {
      const icon = icons.find((i) => i.sizes === size && !i.purpose);
      expect(icon, size).toBeDefined();
    }
    expect(icons.some((i) => i.purpose === "maskable")).toBe(true);
    for (const i of icons) {
      expect(pngSize(i.src).join("x"), i.src).toBe(i.sizes);
    }
  });
});

describe("index.html head", () => {
  const head = () => read("index.html").split("</head>")[0];

  it("links the manifest and a 180 px apple-touch-icon, relatively", () => {
    expect(head()).toContain(
      '<link rel="manifest" href="./manifest.webmanifest">',
    );
    const touch = head().match(
      /<link rel="apple-touch-icon" href="\.\/([^"]+)"/,
    );
    expect(touch).not.toBeNull();
    expect(pngSize(touch?.[1] ?? "")).toEqual([180, 180]);
  });

  it("has the iOS standalone meta and a light and dark theme color", () => {
    expect(head()).toContain(
      '<meta name="apple-mobile-web-app-capable" content="yes" />',
    );
    expect(head()).toMatch(
      /name="theme-color" content="#[0-9a-f]{6}" media="\(prefers-color-scheme: light\)"/,
    );
    expect(head()).toMatch(
      /name="theme-color" content="#[0-9a-f]{6}" media="\(prefers-color-scheme: dark\)"/,
    );
  });
});

describe("service worker", () => {
  it("is registered relative to the page, so it works under /<repo>/", () => {
    expect(read("index.html")).toContain('src="./registerSW.js"');
    expect(read("registerSW.js")).toContain(
      "register('./sw.js', { scope: './' })",
    );
  });

  it("precaches every built file, so a reload works offline", () => {
    expect(precache).toContain("index.html");
    const built = files(out).filter((f) => f !== "sw.js");
    expect(built.filter((f) => !precache.includes(f))).toEqual([]);
    expect(new Set(precache).size).toBe(precache.length);
  });

  it("precaches the audio manifest and every clip in public/audio", () => {
    const dir = "public/audio";
    if (!existsSync(dir)) return;
    const audio = readdirSync(dir)
      .filter((f) => f === "manifest.json" || f.endsWith(".m4a"))
      .map((f) => `audio/${f}`);
    expect(audio.filter((f) => !precache.includes(f))).toEqual([]);
  });
});

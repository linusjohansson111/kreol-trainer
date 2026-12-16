import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// Card audio's manifest, bundled so startup never fetches it. The file stays in public/ for the
// audio tool and the service worker.
const MANIFEST = fileURLToPath(
  new URL("public/audio/manifest.json", import.meta.url),
);
const audioManifest: Plugin = {
  name: "audio-manifest",
  resolveId: (id) =>
    id === "virtual:audio-manifest" ? "\0virtual:audio-manifest" : undefined,
  load(id) {
    if (id !== "\0virtual:audio-manifest") return;
    this.addWatchFile(MANIFEST);
    return `export default JSON.parse(${JSON.stringify(readFileSync(MANIFEST, "utf8"))});`;
  },
};

// The first card waits for one request after the page: its CSS is inlined into index.html
// (which the service worker precaches, so it still launches offline) and the service worker
// registration no longer blocks parsing. The script stays a file: Chrome keeps compiled code for
// scripts the service worker serves, and recompiling an inlined one cost ~14 ms per launch.
const inlineCss: Plugin = {
  name: "inline-css",
  apply: "build",
  enforce: "post",
  generateBundle(_, bundle) {
    const page = bundle["index.html"];
    if (page?.type !== "asset") return;
    page.source = String(page.source)
      .replace(
        /<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+\.css)">/g,
        (_, file: string) => {
          const css = bundle[file];
          if (css?.type !== "asset")
            throw new Error(`inline-css: ${file} is not in the bundle`);
          delete bundle[file];
          return `<style>${String(css.source)}</style>`;
        },
      )
      .replace(
        '<script id="vite-plugin-pwa:register-sw" src=',
        '<script id="vite-plugin-pwa:register-sw" defer src=',
      );
  },
};

// Relative base so the build works under the GitHub Pages project path.
export default defineConfig({
  base: "./",
  plugins: [
    audioManifest,
    inlineCss,
    VitePWA({
      // Our own service worker (src/sw.ts): clips need range responses for iOS.
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      // A plain registration script: no update prompt and no reload, so a new version shows on the next launch.
      injectRegister: "script",
      manifest: {
        id: "./",
        name: "Kreol Morisien trainer",
        short_name: "Kreol",
        description:
          "Spaced-repetition cards and listening practice for Mauritian Creole.",
        lang: "en",
        display: "standalone",
        start_url: "./",
        scope: "./",
        background_color: "#f7f8fd",
        theme_color: "#f7f8fd",
      },
      // Icons generated from public/icon.svg at build time. The art is full bleed, so no padding.
      pwaAssets: {
        image: "public/icon.svg",
        preset: {
          transparent: {
            sizes: [64, 192, 512],
            favicons: [[48, "favicon.ico"]],
            padding: 0,
          },
          maskable: { sizes: [512], padding: 0 },
          apple: { sizes: [180], padding: 0 },
        },
        overrideManifestIcons: true,
        // index.html has a light and a dark theme-color.
        injectThemeColor: false,
      },
      injectManifest: {
        // Everything the app needs offline, every card clip included.
        globPatterns: [
          "**/*.{html,js,css,woff2,svg,png,ico}",
          "audio/manifest.json",
          "audio/*.m4a",
        ],
      },
    }),
  ],
});

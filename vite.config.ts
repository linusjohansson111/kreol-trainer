import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// Relative base so the build works under the GitHub Pages project path.
export default defineConfig({
  base: "./",
  plugins: [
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

# pages-pwa

## Goal

I open the trainer from my iPhone home screen like a native app, and it works offline, card audio included. Every push to `main` publishes it to GitHub Pages automatically.

## Out of scope

- App UI and features (`app-rebuild`), generating audio (`card-audio`).
- Creating the GitHub repo. That happens before the features start, with the user's approval. No custom domain.

## Touches

- `vite.config.ts`: keep `base: "./"`, add the PWA plugin. `package.json`: deps.
- `index.html` `<head>`: manifest link, icons, iOS standalone meta, theme color. `app-rebuild` owns `<body>`.
- `public/`: icons. `public/audio/` belongs to `card-audio`, and this feature only caches it: `audio/manifest.json` plus `audio/*.m4a`, when present.
- `.github/workflows/`: new Pages deploy workflow.

## Decisions

- **Deploy with GitHub Actions on push to `main`:** `npm ci`, `.claude/check`, `npm run build`, then deploy `dist/` to Pages. Pages is enabled with the source set to GitHub Actions (via `gh`). Reason: the user chose GitHub Pages and a public repo.
- **Service worker** (vite-plugin-pwa / Workbox). It precaches the app shell, bundled data, `audio/manifest.json` and every `audio/*.m4a`, so every card plays offline. A new version activates on the next launch without a prompt. Reason: a single user who studies offline on the phone.
- The service worker must not intercept or cache `api.github.com` requests (gist sync), and must leave IndexedDB media alone.
- **iOS standalone.** `display: standalone`, a 180 px apple-touch-icon, the apple-mobile-web-app meta tags, a status bar that follows light/dark, and relative `start_url` and `scope` so it works under `/<repo>/`.
- **Icon.** A simple, calm mark that matches the "calm, focused study" mood, kept in one SVG source file so it can be recolored when `app-rebuild`'s palette lands. 192, 512 and maskable PNGs are generated from it. Reason: the features land in any order.

## Acceptance criteria

- When `npm run build` runs, `dist/` shall contain a web app manifest (name, short_name, `display: standalone`, relative start_url and scope, 192/512/maskable icons) and a service worker.
- When the build is served under a subpath (for example `/kreol-trainer/`), the system shall load and register the service worker.
- When the app has loaded once and the network goes offline, a reload shall still show the app (automated browser test, or a scripted check against the precache list).
- Where `public/audio/manifest.json` and clips exist at build time, the precache list shall include them.
- When a request goes to `api.github.com`, the service worker shall not handle it.
- When a commit lands on `main` on GitHub, the workflow shall deploy, and the Pages URL shall return 200.

## Done when

The Pages URL opens on the user's iPhone, "Add to Home Screen" launches it standalone with its icon, and it still opens in airplane mode (the user confirms).

## Shipping

Landing is pre-approved by the user (2026-12-15): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main. Pushing this feature branch to origin is fine.

/** Authored line icons: 24 px grid, 1.8 stroke, round joins. */
const svg = (body: string, size = 24) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICON = {
  speaker: svg(
    '<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" stroke="none"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.4a8 8 0 0 1 0 11.2"/>',
  ),
  speakerOff: svg(
    '<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="M16 10l4 4M20 10l-4 4"/>',
  ),
  play: svg('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>', 28),
  pause: svg(
    '<path d="M7.5 5.5h3v13h-3zM13.5 5.5h3v13h-3z" fill="currentColor"/>',
    28,
  ),
  prev: svg('<path d="M6 5.5v13M18 6l-8.5 6 8.5 6z" fill="currentColor"/>', 22),
  next: svg('<path d="M18 5.5v13M6 6l8.5 6L6 18z" fill="currentColor"/>', 22),
  back5: svg(
    '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v3.6h3.6"/><text x="12" y="15.2" font-size="7.5" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="system-ui">5</text>',
    22,
  ),
  fwd5: svg(
    '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v3.6h-3.6"/><text x="12" y="15.2" font-size="7.5" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="system-ui">5</text>',
    22,
  ),
  chevronLeft: svg('<path d="M15 5l-7 7 7 7"/>'),
  chevronRight: svg('<path d="M9 5l7 7-7 7"/>', 18),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 20),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>', 20),
  gear: svg(
    '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2 5.5 5.5"/>',
  ),
  search: svg(
    '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    18,
  ),
  wave: svg(
    '<path d="M3 12h1.5M6.5 8v8M10 5v14M13.5 9v6M17 6.5v11M20.5 10.5v3"/>',
    40,
  ),
  file: svg(
    '<path d="M7 3.5h7l4.5 4.5v12.5H7z"/><path d="M14 3.5V8h4.5"/>',
    20,
  ),
  trash: svg('<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/>', 20),
};

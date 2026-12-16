/** Authored line icons: 24 px grid, 1.8 stroke, round caps and joins. */
const svg = (body: string, size = 24) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICON = {
  speaker: svg(
    '<path d="M3.5 9.6h3.4L11.5 6v12l-4.6-3.6H3.5z" fill="currentColor" stroke-width="1.4"/><path d="M15.2 9.2a4 4 0 0 1 0 5.6M18 6.6a7.8 7.8 0 0 1 0 10.8"/>',
    22,
  ),
  speakerOff: svg(
    '<path d="M3.5 9.6h3.4L11.5 6v12l-4.6-3.6H3.5z"/><path d="M16 10l4 4M20 10l-4 4"/>',
    18,
  ),
  play: svg(
    '<path d="M8.5 5.8v12.4a.8.8 0 0 0 1.2.7l9.6-6.2a.8.8 0 0 0 0-1.4L9.7 5.1a.8.8 0 0 0-1.2.7z" fill="currentColor" stroke="none"/>',
    28,
  ),
  pause: svg(
    '<rect x="6.5" y="5" width="3.8" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.7" y="5" width="3.8" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
    28,
  ),
  prev: svg(
    '<path d="M6.5 6v12"/><path d="M18 6.9v10.2a.7.7 0 0 1-1.1.6L10 12.6a.7.7 0 0 1 0-1.2l6.9-5.1a.7.7 0 0 1 1.1.6z" fill="currentColor" stroke="none"/>',
    24,
  ),
  next: svg(
    '<path d="M17.5 6v12"/><path d="M6 6.9v10.2a.7.7 0 0 0 1.1.6l6.9-5.1a.7.7 0 0 0 0-1.2L7.1 6.3A.7.7 0 0 0 6 6.9z" fill="currentColor" stroke="none"/>',
    24,
  ),
  back5: svg(
    '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v3.6h3.6"/><text x="12" y="15.2" font-size="7.5" font-weight="600" text-anchor="middle" fill="currentColor" stroke="none" font-family="-apple-system, system-ui, sans-serif">5</text>',
    24,
  ),
  fwd5: svg(
    '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v3.6h-3.6"/><text x="12" y="15.2" font-size="7.5" font-weight="600" text-anchor="middle" fill="currentColor" stroke="none" font-family="-apple-system, system-ui, sans-serif">5</text>',
    24,
  ),
  chevronLeft: svg('<path d="M14.5 5.5 8 12l6.5 6.5"/>', 24),
  plus: svg('<path d="M12 5.5v13M5.5 12h13"/>', 18),
  minus: svg('<path d="M5.5 12h13"/>', 18),
  close: svg('<path d="M7 7l10 10M17 7 7 17"/>', 20),
  check: svg('<path d="M5.5 12.5l4.2 4.2 8.8-9.4"/>', 28),
  gear: svg(
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 14.6a1.5 1.5 0 0 0 .3 1.7l.1.1a1.9 1.9 0 1 1-2.7 2.7l-.1-.1a1.5 1.5 0 0 0-1.7-.3 1.5 1.5 0 0 0-.9 1.4v.2a1.9 1.9 0 1 1-3.8 0v-.1a1.5 1.5 0 0 0-1-1.4 1.5 1.5 0 0 0-1.7.3l-.1.1a1.9 1.9 0 1 1-2.7-2.7l.1-.1a1.5 1.5 0 0 0 .3-1.7 1.5 1.5 0 0 0-1.4-.9h-.2a1.9 1.9 0 1 1 0-3.8h.1a1.5 1.5 0 0 0 1.4-1 1.5 1.5 0 0 0-.3-1.7l-.1-.1a1.9 1.9 0 1 1 2.7-2.7l.1.1a1.5 1.5 0 0 0 1.7.3h.1a1.5 1.5 0 0 0 .9-1.4v-.2a1.9 1.9 0 1 1 3.8 0v.1a1.5 1.5 0 0 0 .9 1.4 1.5 1.5 0 0 0 1.7-.3l.1-.1a1.9 1.9 0 1 1 2.7 2.7l-.1.1a1.5 1.5 0 0 0-.3 1.7v.1a1.5 1.5 0 0 0 1.4.9h.2a1.9 1.9 0 1 1 0 3.8h-.1a1.5 1.5 0 0 0-1.4.9z"/>',
    22,
  ),
  search: svg(
    '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    18,
  ),
  wave: svg(
    '<path d="M3.5 11v2M7 8v8M10.5 5v14M14 8.5v7M17.5 6.5v11M21 10.5v3"/>',
    28,
  ),
  file: svg(
    '<path d="M7 3.5h7l4.5 4.5v12.5H7z"/><path d="M14 3.5V8h4.5"/>',
    18,
  ),
  trash: svg(
    '<path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.9 12.2a1 1 0 0 0 1 .9h7.2a1 1 0 0 0 1-.9L17.5 7"/>',
    20,
  ),
};

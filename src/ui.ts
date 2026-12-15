/** Small DOM helpers shared by the views. */
export function $<T extends Element = HTMLElement>(
  sel: string,
  root: ParentNode = document,
): T {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`Missing element ${sel}`);
  return el;
}

export function $$<T extends Element = HTMLElement>(
  sel: string,
  root: ParentNode = document,
): T[] {
  return [...root.querySelectorAll<T>(sel)];
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function toast(msg: string): void {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

const sheet = () => $<HTMLDialogElement>("#sheet");

/** Opens the bottom sheet with the given content; elements with [data-close] close it. */
export function openSheet(html: string, label: string): HTMLElement {
  const d = sheet();
  d.innerHTML = `<div class="sheet-body">${html}</div>`;
  d.setAttribute("aria-label", label);
  if (!d.open) d.showModal();
  const f = d.querySelector<HTMLElement>("input:not([type=file]),textarea");
  if (f) setTimeout(() => f.focus(), 40);
  return d.firstElementChild as HTMLElement;
}

export function closeSheet(): void {
  const d = sheet();
  if (d.open) d.close();
}

export function sheetOpen(): boolean {
  return sheet().open;
}

export function initSheet(): void {
  const d = sheet();
  d.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === d || t.closest("[data-close]")) closeSheet();
  });
  d.addEventListener("close", () => {
    d.innerHTML = "";
  });
}

/** True when a key event comes from a text field or an open sheet. */
export function typing(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t?.closest?.("input,textarea,select") || sheetOpen();
}

/** "just now", "5 min ago", "yesterday 14:02" style times for Settings. */
export function ago(at: number, now = Date.now()): string {
  const s = Math.round((now - at) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return new Date(now).toDateString() === d.toDateString()
    ? `today ${time}`
    : `${d.toLocaleDateString([], { day: "numeric", month: "short" })} ${time}`;
}

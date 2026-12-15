/** Aligns the exercise-book ruling (styles.css `.ruled`) with the text written on it. */
const PITCH = 32;
/** A rule is the last pixel row of each 32 px band. */
const RULE = PITCH - 1;

const mod = (a: number, n: number) => ((a % n) + n) % n;

function baseline(el: HTMLElement, top: number): number {
  const probe = document.createElement("span");
  probe.className = "bl";
  el.append(probe);
  const y = probe.getBoundingClientRect().top - top;
  probe.remove();
  return y;
}

/**
 * Moves the ruling so a rule runs under the anchor's baseline, then pads each follower down
 * onto the next rule. Followers must use a 32 px line height so every wrapped line lands too.
 */
export function alignRuling(
  sheet: HTMLElement,
  anchor: HTMLElement | null,
  followers: Iterable<HTMLElement> = [],
): void {
  if (!anchor || !sheet.isConnected || !sheet.offsetParent) return;
  const top = sheet.getBoundingClientRect().top;
  const y0 = baseline(anchor, top);
  sheet.style.setProperty("--rule-y", `${Math.round(mod(y0 - RULE, PITCH))}px`);
  for (const el of followers) {
    el.style.paddingTop = "";
    const d = Math.round(mod(y0 - baseline(el, top), PITCH));
    if (d) el.style.paddingTop = `${d}px`;
  }
}

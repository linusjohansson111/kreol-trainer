/** Spaced-repetition state for one card, ported unchanged from the prototype. */
export interface Srs {
  ivl: number;
  ease: number;
  reps: number;
  due: number;
}

export type Grade = 1 | 2 | 3 | 4;
export const GRADES = ["Again", "Hard", "Good", "Easy"] as const;

const MIN = 6e4;
const DAY = 864e5;
/** A card due sooner than this after grading comes back in the same session. */
export const REQUEUE_WITHIN = 25 * MIN;

/** The prototype's `sched()`: the next state after grading `g` (1 Again … 4 Easy). */
export function sched(prev: Srs | undefined, g: Grade, now: number): Srs {
  let { ivl, ease, reps } = prev ?? { ivl: 0, ease: 2.5, reps: 0 };
  let due: number;
  if (g === 1) {
    reps = 0;
    ivl = 0;
    ease = Math.max(1.3, ease - 0.2);
    due = now + MIN;
  } else if (!reps) {
    if (g === 2) due = now + 6 * MIN;
    else if (g === 3) {
      ivl = 1;
      reps = 1;
      due = now + DAY;
    } else {
      ivl = 4;
      reps = 1;
      ease += 0.15;
      due = now + 4 * DAY;
    }
  } else {
    if (g === 2) {
      ivl = Math.max(1, ivl * 1.2);
      ease = Math.max(1.3, ease - 0.15);
    } else if (g === 3) ivl = Math.max(ivl + 1, ivl * ease);
    else {
      ivl = Math.max(ivl + 2, ivl * ease * 1.3);
      ease += 0.15;
    }
    reps++;
    due = now + ivl * DAY;
  }
  return {
    ivl: Math.round(ivl * 10) / 10,
    ease: Math.round(ease * 100) / 100,
    reps,
    due,
  };
}

/**
 * The session queue: due cards (earliest first) interleaved two-to-one with up to `newLeft`
 * unseen cards in deck order.
 */
export function buildQueue(
  ids: string[],
  srs: Record<string, Srs | undefined>,
  newLeft: number,
  now: number,
): string[] {
  const due = ids
    .filter((id) => {
      const s = srs[id];
      return s && s.due <= now;
    })
    .sort((a, b) => (srs[a]?.due ?? 0) - (srs[b]?.due ?? 0));
  const fresh = ids.filter((id) => !srs[id]).slice(0, Math.max(0, newLeft));
  const queue: string[] = [];
  while (due.length || fresh.length) {
    if (due.length) queue.push(due.shift() as string);
    if (due.length) queue.push(due.shift() as string);
    if (fresh.length) queue.push(fresh.shift() as string);
  }
  return queue;
}

/** Drops the graded head of the queue and re-inserts it 3 places on when it is due again soon. */
export function afterGrade(queue: string[], next: Srs, now: number): string[] {
  const [id, ...rest] = queue;
  if (id !== undefined && next.due < now + REQUEUE_WITHIN) {
    rest.splice(Math.min(3, rest.length), 0, id);
  }
  return rest;
}

/** A short human duration ("6 min", "1 d", "3 mo"), as on the grade buttons. */
export function dur(ms: number): string {
  const m = ms / 6e4;
  if (m < 60) return `${Math.max(1, Math.round(m))} min`;
  const h = m / 60;
  if (h < 24) return `${Math.round(h)} h`;
  const d = h / 24;
  return d < 60 ? `${Math.round(d)} d` : `${Math.round(d / 30)} mo`;
}

/** Local calendar day as YYYY-MM-DD, used for the new-cards-per-day count. */
export function today(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

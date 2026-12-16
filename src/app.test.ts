import { describe, expect, it, vi } from "vitest";
import { App } from "./app";
import type { ClipPlayer } from "./audio";
import { afterGrade, buildQueue, sched } from "./scheduler";

describe("App.prefetchQueue", () => {
  it("decodes the clips of the current card and the next 5, as the queue is built and advances", () => {
    const prefetch = vi.fn();
    const app = new App({ prefetch } as unknown as ClipPlayer);
    const cards = app.cards();
    app.manifest = {
      voice: "facebook/mms-tts-mfe",
      clips: Object.fromEntries(
        cards.map((c) => [c.id, { file: `${c.id}.m4a`, text: c.kr }]),
      ),
    };
    const url = (id: string) => `${app.base}audio/${id}.m4a`;
    const now = Date.now();
    let queue = buildQueue(
      cards.map((c) => c.id),
      {},
      20,
      now,
    );
    app.prefetchQueue(queue);
    expect(prefetch).toHaveBeenLastCalledWith(queue.slice(0, 6).map(url));

    queue = afterGrade(queue, sched(undefined, 4, now), now);
    app.prefetchQueue(queue);
    expect(prefetch).toHaveBeenLastCalledWith(queue.slice(0, 6).map(url));
    expect(prefetch.mock.lastCall?.[0]).toContain(url(queue[5]));
  });
});

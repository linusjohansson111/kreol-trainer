import { describe, expect, it, vi } from "vitest";
import { type AudioEnv, ClipPlayer, clipUrl, type Manifest } from "./audio";

const m: Manifest = {
  voice: "facebook/mms-tts-mfe",
  clips: { "b-mo": { file: "b-mo.m4a", text: "mo" } },
};

describe("clipUrl", () => {
  it("plays a clip only when it was generated from the card's current kr", () => {
    expect(clipUrl(m, { id: "b-mo", kr: "mo" }, "./")).toBe("./audio/b-mo.m4a");
    expect(clipUrl(m, { id: "b-mo", kr: "Mo" }, "./")).toBeNull();
    expect(clipUrl(m, { id: "b-pa", kr: "pa" }, "./")).toBeNull();
    expect(clipUrl(null, { id: "b-mo", kr: "mo" }, "./")).toBeNull();
  });
});

/** A Web Audio stand-in: a buffer is its clip's URL, decoded from the URL's bytes. */
class FakeContext {
  state: AudioContextState = "running";
  destination = {};
  started: string[] = [];
  nodes: { stop: ReturnType<typeof vi.fn> }[] = [];
  resume = vi.fn(async () => {
    this.state = "running";
  });
  async decodeAudioData(bytes: ArrayBuffer) {
    const url = new TextDecoder().decode(bytes);
    if (url.includes("bad")) throw new Error("EncodingError");
    return { url };
  }
  createBufferSource() {
    const n = {
      buffer: null as { url: string } | null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(() => this.started.push(n.buffer?.url ?? "")),
      stop: vi.fn(),
    };
    this.nodes.push(n);
    return n;
  }
}

function setup(o: { webAudio?: boolean; limit?: number } = {}) {
  const ctx = new FakeContext();
  const fetched: string[] = [];
  const el = {
    src: "",
    currentTime: 0,
    play: vi.fn(async () => {}),
    pause: vi.fn(),
  };
  const env: AudioEnv = {
    context: () =>
      o.webAudio === false ? null : (ctx as unknown as AudioContext),
    load: async (url) => {
      fetched.push(url);
      return new TextEncoder().encode(url).buffer as ArrayBuffer;
    },
    element: () => el as unknown as HTMLAudioElement,
  };
  return { player: new ClipPlayer(env, o.limit), ctx, fetched, el };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

/** A speaker list: events dispatched on `root` with `btn` as their target. */
function speaker() {
  const root = new EventTarget();
  const btn = { closest: () => btn };
  const fire = (type: string) => {
    const e = new Event(type);
    Object.defineProperties(e, {
      target: { value: btn },
      button: { value: 0 },
      isPrimary: { value: true },
    });
    root.dispatchEvent(e);
  };
  return { root, fire };
}

describe("ClipPlayer", () => {
  it("starts a decoded clip inside the speaker's pointerdown, and the tap's click doesn't play it again", async () => {
    const { player, ctx } = setup();
    player.prefetch(["a.m4a"]);
    await settle();
    const { root, fire } = speaker();
    player.speakers(root, "[data-say]", () => player.play("a.m4a"));
    fire("pointerdown");
    expect(ctx.started).toEqual(["a.m4a"]);
    fire("click");
    expect(ctx.started).toEqual(["a.m4a"]);
  });

  it("plays on a click with no pointerdown (keyboard, VoiceOver)", async () => {
    const { player, ctx } = setup();
    player.prefetch(["a.m4a"]);
    await settle();
    const { root, fire } = speaker();
    player.speakers(root, "[data-say]", () => player.play("a.m4a"));
    fire("click");
    fire("click");
    expect(ctx.started).toEqual(["a.m4a", "a.m4a"]);
  });

  it("leaves the first tap after launch to its click, through the <audio> element, and resumes Web Audio on a gesture", async () => {
    const { player, ctx, el } = setup();
    ctx.state = "suspended";
    player.prefetch(["a.m4a"]);
    await settle();
    const doc = new EventTarget();
    player.unlockOn(doc);
    const { root, fire } = speaker();
    player.speakers(root, "[data-say]", () => player.play("a.m4a"));
    doc.dispatchEvent(new Event("pointerdown"));
    expect(ctx.resume).toHaveBeenCalledOnce();
    ctx.state = "suspended"; // resume is asynchronous
    fire("pointerdown");
    expect(el.play).not.toHaveBeenCalled();
    fire("click");
    expect(el.play).toHaveBeenCalledOnce();
    expect(el.src).toBe("a.m4a");
    expect(ctx.started).toEqual([]);
  });

  it("plays through the <audio> element when Web Audio is unavailable", () => {
    const { player, fetched, el } = setup({ webAudio: false });
    player.prefetch(["a.m4a"]);
    player.play("a.m4a");
    expect(el.src).toBe("a.m4a");
    expect(el.play).toHaveBeenCalledOnce();
    player.play("a.m4a");
    expect(el.currentTime).toBe(0);
    expect(el.play).toHaveBeenCalledTimes(2);
    expect(fetched).toEqual([]);
    expect(player.instant()).toBe(false);
  });

  it("plays a clip that won't decode through the <audio> element, without fetching it again", async () => {
    const { player, ctx, fetched, el } = setup();
    player.play("bad.m4a");
    await settle();
    expect(el.play).toHaveBeenCalledOnce();
    player.play("bad.m4a");
    expect(el.play).toHaveBeenCalledTimes(2);
    expect(fetched).toEqual(["bad.m4a"]);
    expect(ctx.started).toEqual([]);
  });

  it("leaves a clip the <audio> element must play to the speaker's click, where iOS allows it", async () => {
    const { player, el } = setup();
    player.prefetch(["bad.m4a"]);
    await settle();
    const { root, fire } = speaker();
    player.speakers(root, "[data-say]", () => player.play("bad.m4a"));
    fire("pointerdown");
    expect(el.play).not.toHaveBeenCalled();
    fire("click");
    expect(el.play).toHaveBeenCalledOnce();
  });

  it("silences a clip whose touch turns into a scroll", async () => {
    const { player, ctx } = setup();
    player.prefetch(["a.m4a"]);
    await settle();
    const { root, fire } = speaker();
    player.speakers(root, "[data-say]", () => player.play("a.m4a"));
    fire("pointerdown");
    fire("pointercancel");
    expect(ctx.nodes[0].stop).toHaveBeenCalled();
  });

  it("waits for a clip that isn't decoded yet, and drops it if another is asked for meanwhile", async () => {
    const { player, ctx } = setup();
    player.play("a.m4a");
    await settle();
    expect(ctx.started).toEqual(["a.m4a"]);
    player.play("b.m4a");
    player.play("c.m4a");
    await settle();
    expect(ctx.started).toEqual(["a.m4a", "c.m4a"]);
  });

  it("stops the playing clip when a new one starts", async () => {
    const { player, ctx } = setup();
    player.prefetch(["a.m4a", "b.m4a"]);
    await settle();
    player.play("a.m4a");
    player.play("b.m4a");
    expect(ctx.nodes[0].stop).toHaveBeenCalled();
    expect(ctx.started).toEqual(["a.m4a", "b.m4a"]);
  });

  it("evicts the least recently used clip past the cache limit", async () => {
    const { player, fetched } = setup({ limit: 2 });
    player.prefetch(["a.m4a", "b.m4a"]);
    await settle();
    player.play("a.m4a");
    player.prefetch(["c.m4a"]);
    await settle();
    player.prefetch(["a.m4a", "c.m4a"]);
    expect(fetched).toEqual(["a.m4a", "b.m4a", "c.m4a"]);
    player.prefetch(["b.m4a"]);
    expect(fetched).toEqual(["a.m4a", "b.m4a", "c.m4a", "b.m4a"]);
  });
});

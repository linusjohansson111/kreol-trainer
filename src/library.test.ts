import { describe, expect, it } from "vitest";
import {
  applyHunks,
  diffLines,
  fetchAudio,
  fetchTranscript,
  fmtBytes,
  fmtDur,
  type LibItem,
  libKey,
  libLines,
  loadIndex,
  MEDIA_GIST,
  parseIndex,
  parseTranscript,
  rawUrl,
  saveLibLines,
} from "./library";
import { Store } from "./store";
import { type Line, parseSubs } from "./subs";
import { SYNC_FILE, syncOnce } from "./sync";

const item = (over: Partial<LibItem> & { id: string }): LibItem => ({
  title: `Episode ${over.id}`,
  source: "soundcloud",
  date: "2026-12-01",
  durationSec: 3600,
  audio: `${over.id}.m4a`,
  bytes: 10_800_000,
  transcript: `${over.id}.lines.json`,
  transcriptKind: "machine-draft",
  credit: "Radio One Maurice, Enquête en Direct (SoundCloud)",
  ...over,
});

describe("parseIndex", () => {
  it("skips bad items, drops unknown fields and lists the rest newest first", () => {
    const good = item({ id: "sc-2026-12-01-a" });
    const index = {
      version: 1,
      generatedBy: "radio-capture",
      items: [
        good,
        {
          ...item({ id: "allo-2026-12-14" }),
          source: "allo-maurice",
          transcript: null,
          transcriptKind: null,
          extra: { x: 1 },
        },
        {
          ...item({ id: "pd-001" }),
          source: "paradisec",
          date: "2003-05-17",
          transcriptKind: "human",
        },
        null,
        "not an item",
        { ...good, id: "dup", title: "first dup" },
        { ...good, id: "dup", title: "second dup" },
        { ...good, id: undefined },
        { ...good, id: "../etc" },
        { ...good, id: "bad-source", source: "youtube" },
        { ...good, id: "bad-date", date: "14/12/2026" },
        { ...good, id: "bad-dur", durationSec: "1 h" },
        { ...good, id: "neg-bytes", bytes: -1 },
        { ...good, id: "no-credit", credit: "" },
        { ...good, id: "folder-audio", audio: "audio/x.m4a" },
        { ...good, id: "dot-audio", audio: "..m4a" },
        { ...good, id: "not-m4a", audio: "x.mp3" },
        { ...good, id: "kindless", transcriptKind: null },
        { ...good, id: "odd-kind", transcriptKind: "ai" },
        { ...good, id: "folder-transcript", transcript: "transcripts/x.json" },
      ],
    };
    const items = parseIndex(JSON.parse(JSON.stringify(index)));
    expect(items.map((i) => i.id)).toEqual([
      "allo-2026-12-14",
      "sc-2026-12-01-a",
      "dup",
      "pd-001",
    ]);
    expect(items[2].title).toBe("first dup");
    expect(items[0]).toEqual({
      ...item({ id: "allo-2026-12-14" }),
      source: "allo-maurice",
      transcript: null,
      transcriptKind: null,
    });
    expect(Object.keys(items[0]).sort()).toEqual(Object.keys(good).sort());
  });

  it("treats a document with no items list as empty", () => {
    for (const d of [null, 3, "x", {}, { items: "no" }, []])
      expect(parseIndex(d)).toEqual([]);
  });
});

describe("parseTranscript", () => {
  it("gives the same lines Listen plays for the same subtitles", () => {
    const json = {
      lines: [
        { t0: 3.4, t1: 6, text: "Mo bien, mersi.\nEk twa?" },
        { t0: 0.2, t1: 1, text: "Alo!", speaker: "A" },
        { t0: 1.5, t1: 3.25, text: "  Bonzour,  ki manyer? " },
      ],
    };
    const srt =
      "1\n00:00:00,200 --> 00:00:01,000\nAlo!\n\n2\n00:00:01,500 --> 00:00:03,250\nBonzour, ki manyer?\n\n3\n00:00:03,400 --> 00:00:06,000\nMo bien, mersi.\nEk twa?\n";
    expect(parseTranscript(json)).toEqual(parseSubs(srt));
  });

  it("skips unusable lines and keeps untimed ones after the timed", () => {
    expect(
      parseTranscript({
        lines: [
          { t0: null, t1: null, text: "Untimed" },
          { t0: 2, t1: 1, text: "Ends before it starts" },
          { t0: "1", text: "String time" },
          { t0: 1, t1: 2, text: "   " },
          { t0: 1, t1: 2 },
          7,
          { t0: 0, t1: 0.5, text: "Zero" },
        ],
      }),
    ).toEqual([
      { t0: 0, t1: 0.5, text: "Zero" },
      { t0: 2, t1: null, text: "Ends before it starts" },
      { t0: null, t1: null, text: "Untimed" },
      { t0: null, t1: null, text: "String time" },
    ]);
    expect(parseTranscript({})).toEqual([]);
    expect(parseTranscript(null)).toEqual([]);
  });
});

const L = (n: number): Line[] =>
  Array.from({ length: n }, (_, i) => ({
    t0: i * 2,
    t1: i * 2 + 1.5,
    text: `Liny ${i}`,
  }));

/** A tiny seeded random generator, so failures reproduce. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

describe("diffLines and applyHunks", () => {
  it("rebuild any edited transcript from the base", () => {
    const r = rng(7);
    for (let round = 0; round < 200; round++) {
      const base = L(Math.floor(r() * 40));
      const b = structuredClone(base);
      const edits = Math.floor(r() * 6);
      for (let e = 0; e < edits; e++) {
        const i = Math.floor(r() * (b.length + 1));
        const what = r();
        if (what < 0.3 && b.length) b.splice(Math.min(i, b.length - 1), 1);
        else if (what < 0.6)
          b.splice(i, 0, { t0: null, t1: null, text: `new ${e}` });
        else if (b.length) b[Math.min(i, b.length - 1)].text += " (edited)";
      }
      const hunks = diffLines(base, b);
      expect(applyHunks(base, hunks)).toEqual(b);
      expect(hunks.reduce((n, h) => n + h[2].length, 0)).toBeLessThanOrEqual(
        edits,
      );
    }
  });

  it("falls back to one hunk past the edit limit, still exact", () => {
    const base = L(50);
    const b = base.map((l) => ({ ...l, t0: (l.t0 ?? 0) + 0.1 }));
    const hunks = diffLines(base, b, 10);
    expect(hunks).toHaveLength(1);
    expect(applyHunks(base, hunks)).toEqual(b);
  });

  it("ignores hunks that don't fit the base", () => {
    const base = L(3);
    expect(applyHunks(base, [[2, 5, []]])).toEqual(base);
  });
});

describe("Library line edits", () => {
  it("opens an item without writing to clips, and stores only the user's changes", () => {
    const store = new Store(null);
    const base = L(2000);
    const open = libLines(store, "sc-1", base);
    expect(open).toEqual({ lines: base, stale: false });
    saveLibLines(store, "sc-1", base, open.lines, "Ep 1");
    expect(store.snapshot().clips).toEqual({});

    const edited = structuredClone(open.lines);
    edited[1500].text = "Mo pe aprann kreol";
    edited.splice(10, 1);
    saveLibLines(store, "sc-1", base, edited, "Ep 1");
    const rec = store.snapshot().clips[libKey("sc-1")];
    expect(rec).toBeDefined();
    expect(JSON.stringify(rec).length).toBeLessThan(300);
    // Builds from before the Library list it as a recording instead of crashing.
    expect(rec).toMatchObject({ title: "Ep 1", lines: [] });
    expect(libLines(store, "sc-1", base)).toEqual({
      lines: edited,
      stale: false,
    });

    // The gist's transcript changed: the old edits no longer apply.
    const newer = L(1999);
    expect(libLines(store, "sc-1", newer)).toEqual({
      lines: newer,
      stale: true,
    });

    // Back to the gist's version: the edits go.
    saveLibLines(store, "sc-1", base, base, "Ep 1");
    expect(store.all("clips")).toEqual({});
  });

  it("returns fresh lines, so the player's edits can't leak into the base", () => {
    const store = new Store(null);
    const base = L(3);
    const { lines } = libLines(store, "x", base);
    lines[0].t0 = null;
    expect(base[0].t0).toBe(0);
  });
});

/** GitHub's gists API and raw host, with the sync gist, the media gist and an unrelated one. */
function fakeGitHub() {
  const files: Record<string, unknown> = {
    "index.json": {
      version: 1,
      items: [
        item({ id: "sc-1", bytes: 6 }),
        { ...item({ id: "typo" }), durationSec: "600" },
      ],
    },
    "sc-1.lines.json": { lines: [{ t0: 0, t1: 1, text: "Bonzour" }] },
  };
  const gists: Record<
    string,
    { description: string; files: Record<string, string> }
  > = {
    sync: {
      description: "Kreol Morisien trainer sync",
      files: { [SYNC_FILE]: '{"version":1,"collections":{}}' },
    },
    media: {
      description: MEDIA_GIST,
      files: { "index.json": "", "sc-1.m4a": "", "sc-1.lines.json": "" },
    },
    other: { description: "notes", files: { "a.md": "hi" } },
  };
  const calls: string[] = [];
  const fetchFn = (async (input: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const url = new URL(input);
    calls.push(`${method} ${url.host}${url.pathname}`);
    if (url.host === "gist.githubusercontent.com") {
      const [, owner, id, , name] = url.pathname.split("/");
      if (owner !== "me" || id !== "media")
        return new Response("", { status: 404 });
      if (name === "sc-1.m4a")
        return new Response(new Uint8Array([1, 2, 3, 4, 5, 6]));
      return name in files
        ? Response.json(files[name])
        : new Response("", { status: 404 });
    }
    const view = (id: string) => ({
      id,
      description: gists[id].description,
      owner: { login: "me" },
      files: Object.fromEntries(
        Object.entries(gists[id].files).map(([f, content]) => [f, { content }]),
      ),
    });
    if (url.pathname === "/gists" && method === "GET")
      return Response.json(Object.keys(gists).map(view));
    const id = url.pathname.split("/")[2];
    if (!gists[id]) return new Response("{}", { status: 404 });
    if (method === "PATCH") {
      const body = JSON.parse(String(init.body));
      gists[id].files[SYNC_FILE] = body.files[SYNC_FILE].content;
    }
    return Response.json(view(id));
  }) as typeof fetch;
  return { fetchFn, calls };
}

describe("reading the media gist", () => {
  it("finds it by description and reads its files from the raw host, never from /gists/<id>", async () => {
    const gh = fakeGitHub();
    const got = await loadIndex("tok", gh.fetchFn);
    expect(got?.gist).toEqual({ owner: "me", id: "media" });
    expect(got?.items.map((i) => i.id)).toEqual(["sc-1"]);
    // A download is dropped only once the index stops naming it, not when one field is bad.
    expect(got?.listed).toEqual(new Set(["sc-1", "typo"]));
    const g = got?.gist ?? { owner: "", id: "" };
    const it = got?.items[0] as LibItem;
    expect(await fetchTranscript(g, it, gh.fetchFn)).toEqual([
      { t0: 0, t1: 1, text: "Bonzour" },
    ]);
    const seen: number[] = [];
    const blob = await fetchAudio(g, it, (n) => seen.push(n), gh.fetchFn);
    expect(blob.type).toBe("audio/mp4");
    expect(blob.size).toBe(6);
    expect(seen.at(-1)).toBe(6);
    expect(rawUrl(g, "sc-1.m4a")).toBe(
      "https://gist.githubusercontent.com/me/media/raw/sc-1.m4a",
    );

    // Sync on a new device and on one that knows its gist.
    const store = new Store(null);
    store.put("srs", "b-mo", { ivl: 1 });
    const r = await syncOnce(store, { token: "tok" }, gh.fetchFn);
    expect(r.gistId).toBe("sync");
    await syncOnce(store, { token: "tok", gistId: "sync" }, gh.fetchFn);

    expect(gh.calls).toContain("PATCH api.github.com/gists/sync");
    expect(gh.calls.filter((c) => c.includes("/gists/media"))).toEqual([]);
    expect(
      gh.calls.filter(
        (c) =>
          c.startsWith("GET api.github.com/gists/") && !c.endsWith("/sync"),
      ),
    ).toEqual([]);
  });

  it("reports no media gist as null", async () => {
    const fetchFn = (async () => Response.json([])) as unknown as typeof fetch;
    expect(await loadIndex("tok", fetchFn)).toBeNull();
  });
});

describe("formatting", () => {
  it("shows sizes and durations briefly", () => {
    expect(fmtBytes(31_400_000)).toBe("31 MB");
    expect(fmtBytes(2_450_000)).toBe("2.5 MB");
    expect(fmtBytes(820_000)).toBe("820 KB");
    expect(fmtDur(10_721)).toBe("2 h 59 min");
    expect(fmtDur(720)).toBe("12 min");
    expect(fmtDur(10_800)).toBe("3 h");
    expect(fmtDur(45)).toBe("45 s");
  });
});

import { describe, expect, it } from "vitest";
import {
  fetchAudio,
  fetchTranscript,
  fmtBytes,
  fmtDur,
  type LibItem,
  loadIndex,
  MEDIA_GIST,
  parseIndex,
  parseTranscript,
  rawUrl,
} from "./library";
import { Store } from "./store";
import { SYNC_FILE, syncOnce } from "./sync";

const item = (over: Partial<LibItem> & { id: string }): LibItem => ({
  title: `Episode ${over.id}`,
  source: "soundcloud",
  date: "2026-12-01",
  durationSec: 3600,
  audio: `${over.id}.m4a`,
  bytes: 10_800_000,
  transcript: `${over.id}.lines.json`,
  credit: "Radio One Maurice, Enquête en Direct (SoundCloud)",
  ...over,
});

/** An index entry as the media tools write it. */
const entry = (
  over: Partial<LibItem> & { id: string },
  status = "reviewed",
) => ({
  ...item(over),
  status,
});

describe("parseIndex", () => {
  it("lists only reviewed items", () => {
    const { status: _, ...missing } = entry({ id: "missing" });
    const items = parseIndex({
      version: 1,
      items: [
        missing,
        entry({ id: "recorded" }, "recorded"),
        entry({ id: "filtered" }, "filtered"),
        entry({ id: "rejected" }, "rejected"),
        entry({ id: "reviewed" }),
        entry({ id: "odd" }, "Reviewed"),
      ],
    });
    expect(items.map((i) => i.id)).toEqual(["reviewed"]);
  });

  it("skips bad items, drops unknown fields and lists the rest newest first", () => {
    const good = entry({ id: "sc-2026-12-01-a" });
    const index = {
      version: 1,
      generatedBy: "radio-capture",
      items: [
        good,
        {
          ...entry({ id: "allo-2026-12-14" }),
          source: "allo-maurice",
          transcriptKind: "machine-draft",
          extra: { x: 1 },
        },
        {
          ...entry({ id: "pd-001" }),
          source: "paradisec",
          date: "2003-05-17",
        },
        { ...entry({ id: "add-2026-12-18-tutor" }), source: "added" },
        { ...entry({ id: "no-credit" }), credit: undefined },
        { ...entry({ id: "blank-credit" }), credit: "  " },
        { ...good, id: "odd-credit", credit: 7 },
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
        { ...good, id: "folder-audio", audio: "audio/x.m4a" },
        { ...good, id: "dot-audio", audio: "..m4a" },
        { ...good, id: "not-m4a", audio: "x.mp3" },
        { ...good, id: "no-transcript", transcript: null },
        { ...good, id: "folder-transcript", transcript: "transcripts/x.json" },
      ],
    };
    const items = parseIndex(JSON.parse(JSON.stringify(index)));
    expect(items.map((i) => i.id)).toEqual([
      "add-2026-12-18-tutor",
      "allo-2026-12-14",
      "blank-credit",
      "no-credit",
      "sc-2026-12-01-a",
      "dup",
      "pd-001",
    ]);
    expect(items[5].title).toBe("first dup");
    expect(items[2].credit).toBe("");
    expect(items[3].credit).toBe("");
    expect(items[1]).toEqual({
      ...item({ id: "allo-2026-12-14" }),
      source: "allo-maurice",
    });
    expect(Object.keys(items[1]).sort()).toEqual(
      Object.keys(item({ id: "x" })).sort(),
    );
  });

  it("treats a document with no items list as empty", () => {
    for (const d of [null, 3, "x", {}, { items: "no" }, []])
      expect(parseIndex(d)).toEqual([]);
  });
});

const word = (t0: number, t1: number, w: string, en: string, fr?: true) => ({
  t0,
  t1,
  w,
  en,
  ...(fr ? { fr } : {}),
});

describe("parseTranscript", () => {
  it("reads a version 2 transcript: lines in start order, words with their meanings and French flags", () => {
    expect(
      parseTranscript({
        version: 2,
        lines: [
          {
            t0: 3,
            t1: 4.5,
            words: [word(3.6, 4.5, "kontan", "happy"), word(3, 3.5, "Mo", "I")],
          },
          {
            t0: 0.2,
            t1: 2,
            words: [
              word(0.2, 0.8, "Bonzour", "hello"),
              word(0.9, 2, "monsieur", "sir", true),
            ],
            speaker: "A",
          },
        ],
      }),
    ).toEqual([
      {
        t0: 0.2,
        t1: 2,
        words: [
          { t0: 0.2, t1: 0.8, w: "Bonzour", en: "hello", fr: false },
          { t0: 0.9, t1: 2, w: "monsieur", en: "sir", fr: true },
        ],
      },
      {
        t0: 3,
        t1: 4.5,
        words: [
          { t0: 3, t1: 3.5, w: "Mo", en: "I", fr: false },
          { t0: 3.6, t1: 4.5, w: "kontan", en: "happy", fr: false },
        ],
      },
    ]);
  });

  it("refuses any other version, so nothing unchecked plays", () => {
    const lines = [{ t0: 0, t1: 1, words: [word(0, 1, "Alo", "hello")] }];
    for (const version of [undefined, 1, 3, "2"])
      expect(parseTranscript({ version, lines })).toBeNull();
    expect(
      parseTranscript({ lines: [{ t0: 0, t1: 1, text: "Machine draft" }] }),
    ).toBeNull();
    for (const d of [null, {}, { version: 2 }, { version: 2, lines: "x" }])
      expect(parseTranscript(d)).toBeNull();
  });

  it("skips unusable lines and words", () => {
    const ok = word(0, 1, "Wi", "yes");
    expect(
      parseTranscript({
        version: 2,
        lines: [
          { t0: 2, t1: 1, words: [ok] },
          { t0: null, t1: 1, words: [ok] },
          { t0: 0, t1: 1 },
          { t0: 0, t1: 1, words: [] },
          { t0: 0, t1: 1, words: [word(0, 1, "  ", "x")] },
          7,
          {
            t0: 5,
            t1: 6,
            words: [
              ok,
              word(5.5, 5.4, "Backwards", "dropped"),
              { t0: 5, t1: 6, en: "no word" },
              word(5, 5, "Zero", "still shown"),
              { t0: 5.1, t1: 6, w: "Nomeaning" },
              { ...word(5.2, 6, "Fr", "only true counts"), fr: "yes" },
              null,
            ],
          },
        ],
      }),
    ).toEqual([
      {
        t0: 5,
        t1: 6,
        words: [
          { t0: 0, t1: 1, w: "Wi", en: "yes", fr: false },
          { t0: 5, t1: 5, w: "Zero", en: "still shown", fr: false },
          { t0: 5.1, t1: 6, w: "Nomeaning", en: "?", fr: false },
          { t0: 5.2, t1: 6, w: "Fr", en: "only true counts", fr: false },
        ],
      },
    ]);
    expect(parseTranscript({ version: 2, lines: [] })).toEqual([]);
  });
});

/** GitHub's gists API and raw host, with the sync gist, the media gist and an unrelated one. */
function fakeGitHub() {
  const files: Record<string, unknown> = {
    "index.json": {
      version: 1,
      items: [
        entry({ id: "sc-1", bytes: 6 }),
        entry({ id: "sc-2" }, "filtered"),
        { ...entry({ id: "typo" }), durationSec: "600" },
      ],
    },
    "sc-1.lines.json": {
      version: 2,
      lines: [{ t0: 0, t1: 1, words: [word(0, 1, "Bonzour", "hello")] }],
    },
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
    const g = got?.gist ?? { owner: "", id: "" };
    const it = got?.items[0] as LibItem;
    expect(await fetchTranscript(g, it, gh.fetchFn)).toEqual([
      {
        t0: 0,
        t1: 1,
        words: [{ t0: 0, t1: 1, w: "Bonzour", en: "hello", fr: false }],
      },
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

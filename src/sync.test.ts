import { describe, expect, it } from "vitest";
import { Store } from "./store";
import { SYNC_FILE, SyncError, syncOnce } from "./sync";

class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

/** A tiny in-memory stand-in for the GitHub gists API. */
function fakeGitHub(token = "good") {
  const gists = new Map<string, Record<string, string>>();
  gists.set("other", { "notes.md": "hi" });
  let n = 0;
  const calls: string[] = [];
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const path = url.replace("https://api.github.com", "");
    calls.push(`${method} ${path.replace(/\?.*/, "")}`);
    const auth = (init.headers as Record<string, string>).Authorization;
    if (auth !== `Bearer ${token}`) return new Response("{}", { status: 401 });
    const view = (id: string) => ({
      id,
      files: Object.fromEntries(
        Object.entries(gists.get(id) ?? {}).map(([f, content]) => [
          f,
          { content },
        ]),
      ),
    });
    const body = init.body ? JSON.parse(String(init.body)) : null;
    if (method === "GET" && path.startsWith("/gists?"))
      return Response.json([...gists.keys()].map(view));
    if (method === "POST" && path === "/gists") {
      const id = `g${++n}`;
      gists.set(id, { [SYNC_FILE]: body.files[SYNC_FILE].content });
      return Response.json(view(id), { status: 201 });
    }
    const id = path.split("/")[2];
    if (!gists.has(id)) return new Response("{}", { status: 404 });
    if (method === "PATCH") {
      gists.set(id, {
        ...gists.get(id),
        [SYNC_FILE]: body.files[SYNC_FILE].content,
      });
    }
    return Response.json(view(id));
  }) as typeof fetch;
  const doc = (id: string) => JSON.parse(gists.get(id)?.[SYNC_FILE] ?? "{}");
  return { fetchFn, gists, calls, doc };
}

describe("syncOnce", () => {
  it("creates a private gist, then a second device finds it by file name and converges", async () => {
    const gh = fakeGitHub();
    const a = new Store(new MemStorage());
    a.put("srs", "b-mo", { ivl: 1, ease: 2.5, reps: 1, due: 5 });
    a.put("cards", "c-zwe-1", { kr: "zwe", en: "to play", custom: true });
    const r1 = await syncOnce(a, { token: "good" }, gh.fetchFn);
    expect(r1.gistId).toBe("g1");
    expect(gh.doc("g1").version).toBe(1);
    expect(Object.keys(gh.doc("g1").collections)).toEqual([
      "srs",
      "cards",
      "gloss",
      "clips",
      "meta",
    ]);

    const b = new Store(new MemStorage());
    b.put("srs", "b-pa", { ivl: 4, ease: 2.65, reps: 1, due: 9 });
    const r2 = await syncOnce(b, { token: "good" }, gh.fetchFn);
    expect(r2).toEqual({ gistId: "g1", changedLocal: true });
    expect(b.get("cards", "c-zwe-1")).toMatchObject({ kr: "zwe" });

    await syncOnce(a, { token: "good", gistId: "g1" }, gh.fetchFn);
    expect(a.all("srs")).toEqual(b.all("srs"));
    expect(Object.keys(a.all("srs"))).toEqual(["b-mo", "b-pa"]);
  });

  it("does not write the gist when nothing changed", async () => {
    const gh = fakeGitHub();
    const a = new Store(new MemStorage());
    a.put("meta", "settings", { newPerDay: 20 });
    await syncOnce(a, { token: "good" }, gh.fetchFn);
    gh.calls.length = 0;
    await syncOnce(a, { token: "good", gistId: "g1" }, gh.fetchFn);
    expect(gh.calls).toEqual(["GET /gists/g1"]);
  });

  it("syncs deletions as tombstones", async () => {
    const gh = fakeGitHub();
    const a = new Store(new MemStorage());
    a.put("gloss", "lakaz", { w: "lakaz", en: "home" });
    await syncOnce(a, { token: "good" }, gh.fetchFn);
    const b = new Store(new MemStorage());
    await syncOnce(b, { token: "good" }, gh.fetchFn);
    b.del("gloss", "lakaz");
    await syncOnce(b, { token: "good", gistId: "g1" }, gh.fetchFn);
    await syncOnce(a, { token: "good", gistId: "g1" }, gh.fetchFn);
    expect(a.get("gloss", "lakaz")).toBeUndefined();
    expect(gh.doc("g1").collections.gloss.lakaz.deleted).toBe(true);
  });

  it("fails with a readable error on a bad token or no network, leaving local data alone", async () => {
    const a = new Store(new MemStorage());
    a.put("srs", "b-mo", { ivl: 1, ease: 2.5, reps: 1, due: 5 });
    await expect(
      syncOnce(a, { token: "bad" }, fakeGitHub().fetchFn),
    ).rejects.toThrow(/rejected the token/);
    const offline = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    const err = await syncOnce(a, { token: "good" }, offline).catch((e) => e);
    expect(err).toBeInstanceOf(SyncError);
    expect(err.message).toMatch(/Can't reach GitHub/);
    expect(a.get("srs", "b-mo")).toMatchObject({ ivl: 1 });
  });
});

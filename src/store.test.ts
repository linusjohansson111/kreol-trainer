import { describe, expect, it } from "vitest";
import { Store } from "./store";

class MemStorage {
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

describe("Store.absorb (two tabs on one localStorage)", () => {
  it("keeps both tabs' writes", () => {
    const ls = new MemStorage() as unknown as Storage;
    const a = new Store(ls);
    const b = new Store(ls);
    a.put("srs", "b-mo", { ease: 2.5 });
    b.put("srs", "b-pa", { ease: 2.3 }); // b's stale copy overwrites a's record on disk
    expect(Object.keys(JSON.parse(ls.getItem("kreol.srs") ?? "{}"))).toEqual([
      "b-pa",
    ]);

    let remote = 0;
    a.onChange((o) => o === "remote" && remote++);
    a.absorb("kreol.srs", ls.getItem("kreol.srs"));
    expect(remote).toBe(1);
    expect(Object.keys(a.all("srs")).sort()).toEqual(["b-mo", "b-pa"]);
    // a was ahead, so it wrote the merged set back
    const disk = ls.getItem("kreol.srs");
    expect(Object.keys(JSON.parse(disk ?? "{}")).sort()).toEqual([
      "b-mo",
      "b-pa",
    ]);

    let bWrites = 0;
    const set = ls.setItem.bind(ls);
    ls.setItem = (k, v) => {
      bWrites++;
      set(k, v);
    };
    b.absorb("kreol.srs", disk);
    expect(Object.keys(b.all("srs")).sort()).toEqual(["b-mo", "b-pa"]);
    expect(bWrites).toBe(0); // nothing newer on b's side: no write, so no ping-pong
  });

  it("ignores other keys and bad JSON", () => {
    const ls = new MemStorage() as unknown as Storage;
    const a = new Store(ls);
    a.absorb("kreol.device", '{"token":"x"}');
    a.absorb("kreol.srs", "{not json");
    a.absorb(null, null);
    expect(a.all("srs")).toEqual({});
  });
});

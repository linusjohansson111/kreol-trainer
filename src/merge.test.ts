import { describe, expect, it } from "vitest";
import { emptySet, mergeSets, type RecordSet } from "./merge";

const set = (p: Partial<RecordSet>): RecordSet => ({ ...emptySet(), ...p });

describe("mergeSets", () => {
  it("keeps the newer updatedAt per record, from either side", () => {
    const local = set({
      srs: {
        a: { ivl: 1, updatedAt: 10 },
        b: { ivl: 2, updatedAt: 30 },
        onlyLocal: { ivl: 3, updatedAt: 5 },
      },
    });
    const remote = set({
      srs: {
        a: { ivl: 9, updatedAt: 20 },
        b: { ivl: 8, updatedAt: 25 },
        onlyRemote: { ivl: 4, updatedAt: 1 },
      },
    });
    const { merged, localChanged, remoteChanged } = mergeSets(local, remote);
    expect(merged.srs).toEqual({
      a: { ivl: 9, updatedAt: 20 },
      b: { ivl: 2, updatedAt: 30 },
      onlyLocal: { ivl: 3, updatedAt: 5 },
      onlyRemote: { ivl: 4, updatedAt: 1 },
    });
    expect(localChanged).toBe(true);
    expect(remoteChanged).toBe(true);
  });

  it("keeps tombstones, and a newer tombstone beats an older edit and vice versa", () => {
    const local = set({
      cards: {
        x: { deleted: true, updatedAt: 50 },
        y: { kr: "y2", en: "again", updatedAt: 70 },
      },
    });
    const remote = set({
      cards: {
        x: { kr: "x", en: "old", updatedAt: 40 },
        y: { deleted: true, updatedAt: 60 },
        z: { deleted: true, updatedAt: 1 },
      },
    });
    const { merged } = mergeSets(local, remote);
    expect(merged.cards.x).toEqual({ deleted: true, updatedAt: 50 });
    expect(merged.cards.y).toEqual({ kr: "y2", en: "again", updatedAt: 70 });
    expect(merged.cards.z).toEqual({ deleted: true, updatedAt: 1 });
  });

  it("reports no changes when both sides agree, and converges from either direction", () => {
    const a = set({ meta: { settings: { newPerDay: 20, updatedAt: 5 } } });
    expect(mergeSets(a, structuredClone(a))).toMatchObject({
      localChanged: false,
      remoteChanged: false,
    });
    const b = set({ meta: { settings: { newPerDay: 30, updatedAt: 5 } } });
    expect(mergeSets(a, b).merged).toEqual(mergeSets(b, a).merged);
  });

  it("tolerates missing collections", () => {
    const { merged, localChanged } = mergeSets(
      {},
      { gloss: { w: { en: "x", updatedAt: 1 } } },
    );
    expect(merged.gloss.w).toEqual({ en: "x", updatedAt: 1 });
    expect(merged.clips).toEqual({});
    expect(localChanged).toBe(true);
  });
});

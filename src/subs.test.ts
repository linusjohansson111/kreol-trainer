import { describe, expect, it } from "vitest";
import {
  findLine,
  findPrev,
  findWord,
  fmt,
  type Line,
  type Word,
} from "./subs";

const W = (t0: number, t1: number, w: string): Word => ({
  t0,
  t1,
  w,
  en: w,
  fr: false,
});

const lines: Line[] = [
  { t0: 1, t1: 2.5, words: [W(1, 1.4, "Bonzour"), W(1.6, 2.5, "zot")] },
  { t0: 3, t1: 4, words: [W(3, 4, "Mersi")] },
  { t0: 6, t1: 9, words: [W(6, 9, "Salam")] },
];

describe("findLine and findPrev", () => {
  it("find the playing line, gaps, and the last line started", () => {
    expect(findLine(lines, 0.5)).toBe(-1);
    expect(findLine(lines, 1)).toBe(0);
    expect(findLine(lines, 2.4)).toBe(0);
    expect(findLine(lines, 2.5)).toBe(-1);
    expect(findLine(lines, 3.5)).toBe(1);
    expect(findLine(lines, 5)).toBe(-1);
    expect(findLine(lines, 8.9)).toBe(2);
    expect(findLine(lines, 9)).toBe(-1);
    expect(findPrev(lines, 0.5)).toBe(-1);
    expect(findPrev(lines, 5)).toBe(1);
    expect(findPrev(lines, 100)).toBe(2);
    expect(findLine([], 1)).toBe(-1);
  });
});

describe("findWord", () => {
  it("finds the word whose t0..t1 holds the time, and none between words", () => {
    const ws = lines[0].words;
    expect(findWord(ws, 1)).toBe(0);
    expect(findWord(ws, 1.39)).toBe(0);
    expect(findWord(ws, 1.5)).toBe(-1);
    expect(findWord(ws, 1.6)).toBe(1);
    expect(findWord(ws, 2.5)).toBe(-1);
  });
});

describe("fmt", () => {
  it("shows m:ss", () => {
    expect(fmt(0)).toBe("0:00");
    expect(fmt(62.7)).toBe("1:02");
    expect(fmt(Number.NaN)).toBe("–");
  });
});

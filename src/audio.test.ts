import { describe, expect, it } from "vitest";
import { clipUrl, type Manifest } from "./audio";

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

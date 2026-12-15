import { describe, expect, it } from "vitest";
import { norm } from "./text";

describe("norm", () => {
  it("lowercases and strips punctuation and edge apostrophes", () => {
    expect(norm("Manze?")).toBe("manze");
    expect(norm("'nn")).toBe("nn");
    expect(norm("to'nn")).toBe("to'nn");
  });
});

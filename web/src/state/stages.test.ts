import { describe, expect, it } from "vitest";
import { makeProgress } from "../engine/progress";
import { alignView } from "./stages";

describe("alignView", () => {
  it("starts at zero instead of an unknown amount", () => {
    expect(alignView(makeProgress("prepare", "", null), false).overall).toBe(0);
    expect(alignView(makeProgress("prepare", "", 0), false).overall).toBe(0);
  });

  it("never goes backwards from preparing to matching", () => {
    const sequence = [
      makeProgress("prepare", "", 0),
      makeProgress("model", "", 0),
      makeProgress("model", "", 0.5, { done: 5, total: 10 }),
      makeProgress("model", "", 1, { done: 10, total: 10 }),
      makeProgress("embed", "", 0, { done: 0, total: 100 }),
      makeProgress("embed", "", 0.5, { done: 50, total: 100 }),
      makeProgress("embed", "", 1, { done: 100, total: 100 }),
      makeProgress("match", "", null),
    ];
    const overall = sequence.map((progress) => alignView(progress, false).overall);
    expect(overall).toEqual([...overall].sort((a, b) => a - b));
    expect(overall[0]).toBe(0);
    expect(overall.at(-1)).toBeLessThan(1);
    expect(alignView(sequence[0], true).overall).toBe(1);
  });
});

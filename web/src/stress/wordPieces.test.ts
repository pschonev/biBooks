import { describe, expect, it } from "vitest";
import { aggregateWords, labelAt, locateTokens, softmaxRow } from "./wordPieces";

const UNKNOWN = "[UNK]";

describe("locateTokens", () => {
  it("walks the text and joins ## pieces to the word before", () => {
    const spans = locateTokens("приветствие мир", ["привет", "##ствие", "мир"], UNKNOWN);
    expect(spans).toEqual([
      { start: 0, end: 6, isSubword: false },
      { start: 6, end: 11, isSubword: true },
      { start: 12, end: 15, isSubword: false },
    ]);
  });

  it("treats punctuation as its own token", () => {
    const spans = locateTokens("да, нет.", ["да", ",", "нет", "."], UNKNOWN);
    expect(spans.map((s) => [s.start, s.end])).toEqual([
      [0, 2],
      [2, 3],
      [4, 7],
      [7, 8],
    ]);
  });

  it("gives an unknown token the whole word and never marks it as a subword", () => {
    const spans = locateTokens("a ☃☃ b", ["a", UNKNOWN, "b"], UNKNOWN);
    expect(spans.map((s) => [s.start, s.end, s.isSubword])).toEqual([
      [0, 1, false],
      [2, 4, false],
      [5, 6, false],
    ]);
  });
});

describe("aggregateWords", () => {
  it("averages the scores of the pieces of a word", () => {
    const spans = [
      { start: 0, end: 3, isSubword: false },
      { start: 3, end: 5, isSubword: true },
      { start: 6, end: 8, isSubword: false },
    ];
    const scores = [
      [0.9, 0.1],
      [0.3, 0.7],
      [0.2, 0.8],
    ];
    expect(aggregateWords(spans, scores, ["NO_YO", "YO"])).toEqual([
      { entity: "NO_YO", start: 0, end: 5 },
      { entity: "YO", start: 6, end: 8 },
    ]);
  });

  it("returns nothing without tokens", () => {
    expect(aggregateWords([], [], ["NO_YO"])).toEqual([]);
  });
});

describe("labelAt", () => {
  const entities = [
    { entity: "NO_YO", start: 0, end: 3 },
    { entity: "YO", start: 4, end: 7 },
  ];

  it("finds the entity that covers a position", () => {
    expect(labelAt(entities, 0, "x")).toBe("NO_YO");
    expect(labelAt(entities, 5, "x")).toBe("YO");
  });

  it("falls back between and outside the entities", () => {
    expect(labelAt(entities, 3, "x")).toBe("x");
    expect(labelAt(entities, 7, "x")).toBe("x");
    expect(labelAt([], 0, "x")).toBe("x");
  });
});

describe("softmaxRow", () => {
  it("normalizes one row of a flat array", () => {
    const row = softmaxRow([0, 0, 1, 1], 2, 2);
    expect(row[0]).toBeCloseTo(0.5);
    expect(row[0] + row[1]).toBeCloseTo(1);
  });
});

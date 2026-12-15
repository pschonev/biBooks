import { describe, expect, it } from "vitest";
import { assertValidAlignment } from "./alignment";
import {
  deleteSentences,
  editSentence,
  mergeSentences,
  skipEnd,
  skipStart,
} from "./cleanup";
import type { ProjectPair, SideState } from "./project";
import { alignmentAfter, canKeepAlignment, removeSentences } from "./remap";

function pair(source: number[], target: number[], approved = false): ProjectPair {
  return { source, target, score: 0.1, manual: false, approved };
}

const PAIRS: ProjectPair[] = [
  pair([0], [0]),
  pair([1, 2], [1], true),
  pair([3], []),
  pair([4], [2, 3]),
];

function side(count: number): SideState {
  return {
    sentences: Array.from({ length: count }, (_, i) => `s${i}`),
    chapter_starts: [],
    cleanup: [],
  };
}

describe("removeSentences", () => {
  it("drops a sentence in the middle, shifts the rest and marks the pair as edited", () => {
    const next = removeSentences(PAIRS, "source", [2]);
    expect(next[1]).toEqual({
      source: [1],
      target: [1],
      score: null,
      manual: true,
      approved: false,
    });
    expect(next[2]).toEqual(pair([2], []));
    expect(next[3]).toEqual(pair([3], [2, 3]));
    assertValidAlignment(next, 4, 4);
  });

  it("removes a pair that loses everything", () => {
    const next = removeSentences(PAIRS, "source", [3]);
    expect(next).toHaveLength(3);
    expect(next.map((p) => p.source)).toEqual([[0], [1, 2], [3]]);
    assertValidAlignment(next, 4, 4);
  });

  it("keeps a pair that still has the other side", () => {
    const next = removeSentences(PAIRS, "source", [0]);
    expect(next[0]).toEqual({
      source: [],
      target: [0],
      score: null,
      manual: true,
      approved: false,
    });
    assertValidAlignment(next, 4, 4);
  });

  it("works on the target side", () => {
    const next = removeSentences(PAIRS, "target", [1, 2]);
    expect(next.map((p) => p.target)).toEqual([[0], [], [], [1]]);
    expect(next[1].score).toBeNull();
    expect(next[3].source).toEqual([4]);
    assertValidAlignment(next, 5, 2);
  });

  it("handles several indices at once and leaves untouched pairs as they were", () => {
    const next = removeSentences(PAIRS, "source", [0, 2, 3]);
    expect(next).toHaveLength(3);
    expect(next[0].source).toEqual([]);
    expect(next[1].source).toEqual([0]);
    expect(next[2]).toEqual(pair([1], [2, 3]));
    assertValidAlignment(next, 2, 4);
  });
});

describe("alignmentAfter", () => {
  const before = side(5);

  it("follows deletes and skips", () => {
    const deleted = deleteSentences(before, [1, 2]);
    const next = alignmentAfter(PAIRS, "source", before, deleted);
    assertValidAlignment(next ?? [], 3, 4);

    const trimmed = skipEnd(skipStart(before, 1), 1);
    const kept = alignmentAfter(PAIRS, "source", before, trimmed);
    assertValidAlignment(kept ?? [], 3, 4);
  });

  it("marks the pair of an edited sentence without changing indices", () => {
    const edited = editSentence(before, 1, "changed");
    const next = alignmentAfter(PAIRS, "source", before, edited);
    expect(next?.[1]).toEqual({
      source: [1, 2],
      target: [1],
      score: null,
      manual: true,
      approved: false,
    });
    expect(next?.[0]).toBe(PAIRS[0]);
  });

  it("gives up for merges", () => {
    const merged = mergeSentences(before, 0);
    expect(canKeepAlignment(before, merged)).toBe(false);
    expect(alignmentAfter(PAIRS, "source", before, merged)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  assertValidAlignment,
  clampSelection,
  defaultSplit,
  detachSide,
  isValidSplit,
  joinSentences,
  mergeWithNext,
  moveToNext,
  moveToPrevious,
  pairsFromEngine,
  selectionAfter,
  setApproved,
  splitPair,
  toEnginePairs,
  validateAlignment,
} from "./alignment";
import type { ProjectPair } from "./project";

function pair(source: number[], target: number[], score: number | null = 0.1): ProjectPair {
  return { source, target, score, manual: false, approved: false };
}

const BASE: ProjectPair[] = [
  pair([0], [0]),
  pair([1, 2], [1]),
  pair([3], [2, 3]),
  pair([4], []),
  pair([], [4]),
  pair([5], [5]),
];
const SOURCE_COUNT = 6;
const TARGET_COUNT = 6;

function check(pairs: ProjectPair[]): void {
  assertValidAlignment(pairs, SOURCE_COUNT, TARGET_COUNT);
}

describe("validation mirror of check_side", () => {
  it("accepts a partition and rejects gaps, duplicates and empty pairs", () => {
    expect(validateAlignment(BASE, SOURCE_COUNT, TARGET_COUNT)).toBeNull();
    expect(validateAlignment([pair([0], [0]), pair([2], [1])], 3, 2)).toMatch(/missing/);
    expect(validateAlignment([pair([0], [0]), pair([0], [1])], 1, 2)).toMatch(/duplicate/);
    expect(validateAlignment([pair([0, 2], [0])], 3, 1)).toMatch(/consecutive/);
    expect(validateAlignment([pair([], [])], 0, 0)).toMatch(/no source and no target/);
    expect(validateAlignment([pair([0], [0])], 2, 1)).toMatch(/not in any pair/);
    expect(validateAlignment([], 1, 1)).toMatch(/not in any pair/);
  });
});

describe("moving sentences", () => {
  it("moves the first sentence of a side to the previous pair", () => {
    const next = moveToPrevious(BASE, 1, "source");
    expect(next[0]).toEqual({ source: [0, 1], target: [0], score: null, manual: true, approved: false });
    expect(next[1]).toEqual({ source: [2], target: [1], score: null, manual: true, approved: false });
    expect(next[2]).toBe(BASE[2]);
    check(next);
  });

  it("moves the last sentence of a side to the next pair", () => {
    const next = moveToNext(BASE, 2, "target");
    expect(next[2].target).toEqual([2]);
    expect(next[3]).toEqual({ source: [4], target: [3], score: null, manual: true, approved: false });
    check(next);
  });

  it("removes a pair that becomes empty", () => {
    const next = moveToNext(BASE, 3, "source");
    expect(next).toHaveLength(BASE.length - 1);
    expect(next[3]).toEqual({ source: [4], target: [4], score: null, manual: true, approved: false });
    check(next);
  });

  it("can fill a side that was empty", () => {
    const next = moveToPrevious(BASE, 4, "target");
    expect(next[3]).toEqual({ source: [4], target: [4], score: null, manual: true, approved: false });
    expect(next).toHaveLength(BASE.length - 1);
    check(next);
  });

  it("rejects impossible moves without changing anything", () => {
    expect(() => moveToPrevious(BASE, 0, "source")).toThrow(RangeError);
    expect(() => moveToNext(BASE, BASE.length - 1, "source")).toThrow(RangeError);
    expect(() => moveToNext(BASE, 3, "target")).toThrow(RangeError);
    expect(() => moveToPrevious(BASE, 99, "source")).toThrow(RangeError);
  });
});

describe("merging, splitting and separating", () => {
  it("merges a pair with the next one", () => {
    const next = mergeWithNext(BASE, 1);
    expect(next).toHaveLength(BASE.length - 1);
    expect(next[1]).toEqual({
      source: [1, 2, 3],
      target: [1, 2, 3],
      score: null,
      manual: true,
      approved: false,
    });
    check(next);
    expect(() => mergeWithNext(BASE, BASE.length - 1)).toThrow(RangeError);
  });

  it("splits a pair at a point on each side", () => {
    const next = splitPair(BASE, 2, 0, 1);
    expect(next[2]).toEqual({ source: [], target: [2], score: null, manual: true, approved: false });
    expect(next[3]).toEqual({ source: [3], target: [3], score: null, manual: true, approved: false });
    check(next);
  });

  it("allows an unmatched half on either end", () => {
    check(splitPair(BASE, 1, 2, 0));
    check(splitPair(BASE, 1, 1, 1));
    check(splitPair(BASE, 1, 0, 1));
  });

  it("refuses splits that leave a half empty or out of range", () => {
    const target = BASE[1];
    expect(isValidSplit(target, 0, 0)).toBe(false);
    expect(isValidSplit(target, 2, 1)).toBe(false);
    expect(isValidSplit(target, 3, 0)).toBe(false);
    expect(isValidSplit(target, 1.5, 0)).toBe(false);
    expect(() => splitPair(BASE, 1, 2, 1)).toThrow(RangeError);
  });

  it("proposes a valid split for every splittable pair", () => {
    for (const candidate of BASE.filter((p) => p.source.length + p.target.length > 1)) {
      const [a, b] = defaultSplit(candidate);
      expect(isValidSplit(candidate, a, b)).toBe(true);
    }
    expect(defaultSplit(BASE[1])).toEqual([1, 1]);
    expect(defaultSplit(pair([0], [0]))).toEqual([1, 0]);
  });

  it("separates one side into its own unmatched pair", () => {
    const next = detachSide(BASE, 1, "target");
    expect(next[1]).toEqual({ source: [], target: [1], score: null, manual: true, approved: false });
    expect(next[2]).toEqual({ source: [1, 2], target: [], score: null, manual: true, approved: false });
    check(next);
    expect(() => detachSide(BASE, 3, "source")).toThrow(RangeError);
  });
});

describe("approving", () => {
  it("sets and clears the flag on one pair only", () => {
    const approved = setApproved(BASE, 1, true);
    expect(approved[1]).toEqual({ ...BASE[1], approved: true });
    expect(approved[0]).toBe(BASE[0]);
    expect(setApproved(approved, 1, false)[1].approved).toBe(false);
    expect(() => setApproved(BASE, 99, true)).toThrow(RangeError);
  });

  it("is cleared on pairs that an edit creates", () => {
    const approved = setApproved(BASE, 1, true);
    expect(mergeWithNext(approved, 1)[1].approved).toBe(false);
    expect(moveToNext(approved, 1, "source")[1].approved).toBe(false);
    expect(detachSide(approved, 1, "target").map((p) => p.approved)).not.toContain(true);
  });
});

describe("invariants under random edits", () => {
  function random(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pick(next: () => number, count: number): number {
    return Math.floor(next() * count);
  }

  function step(pairs: ProjectPair[], next: () => number): ProjectPair[] {
    const index = pick(next, pairs.length);
    const side = next() < 0.5 ? "source" : "target";
    const current = pairs[index];
    switch (pick(next, 5)) {
      case 0:
        return index > 0 && current[side].length > 0
          ? moveToPrevious(pairs, index, side)
          : pairs;
      case 1:
        return index < pairs.length - 1 && current[side].length > 0
          ? moveToNext(pairs, index, side)
          : pairs;
      case 2:
        return index < pairs.length - 1 ? mergeWithNext(pairs, index) : pairs;
      case 3: {
        const sourceCut = pick(next, current.source.length + 1);
        const targetCut = pick(next, current.target.length + 1);
        return isValidSplit(current, sourceCut, targetCut)
          ? splitPair(pairs, index, sourceCut, targetCut)
          : pairs;
      }
      default:
        return current.source.length > 0 && current.target.length > 0
          ? detachSide(pairs, index, side)
          : pairs;
    }
  }

  it("keeps every index exactly once, in order, after many operations", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const next = random(seed);
      let pairs = BASE;
      for (let i = 0; i < 300; i += 1) {
        pairs = step(pairs, next);
        check(pairs);
      }
    }
  });
});

describe("selection after an edit", () => {
  it("keeps the pair that was acted on selected", () => {
    const up = moveToPrevious(BASE, 1, "source");
    expect(up[selectionAfter("previous", 1, BASE.length, up.length) ?? -1].source).toEqual([2]);

    const upRemoved = moveToPrevious(BASE, 3, "source");
    const upIndex = selectionAfter("previous", 3, BASE.length, upRemoved.length);
    expect(upIndex).toBe(2);
    expect(upRemoved[upIndex ?? -1].source).toContain(4);

    const downRemoved = moveToNext(BASE, 3, "source");
    const downIndex = selectionAfter("next", 3, BASE.length, downRemoved.length);
    expect(downRemoved[downIndex ?? -1].source).toContain(4);

    const joined = mergeWithNext(BASE, 1);
    expect(joined[selectionAfter("join", 1, BASE.length, joined.length) ?? -1].source).toEqual([1, 2, 3]);

    const split = splitPair(BASE, 1, 1, 0);
    expect(split[selectionAfter("split", 1, BASE.length, split.length) ?? -1].source).toEqual([1]);
  });

  it("clamps to the list and clears when it is empty", () => {
    expect(selectionAfter("next", 5, 6, 4)).toBe(3);
    expect(selectionAfter("next", 0, 1, 0)).toBeNull();
    expect(clampSelection(7, 3)).toBe(2);
    expect(clampSelection(null, 3)).toBeNull();
    expect(clampSelection(-1, 3)).toBe(0);
  });
});

describe("engine conversion", () => {
  it("round-trips pairs and joins sentences with a space", () => {
    const source = ["A.", "B.", "C."];
    const target = ["X.", "Y."];
    const pairs = [pair([0, 1], [0]), pair([2], [1], null)];
    const engine = toEnginePairs(pairs, source, target);
    expect(engine[0].source_text).toBe("A. B.");
    expect(engine[0].target_text).toBe("X.");
    expect(engine[1].score).toBe(1);
    expect(pairsFromEngine(engine)).toEqual([
      { source: [0, 1], target: [0], score: 0.1, manual: false, approved: false },
      { source: [2], target: [1], score: 1, manual: false, approved: false },
    ]);
    expect(joinSentences(source, [])).toBe("");
  });
});

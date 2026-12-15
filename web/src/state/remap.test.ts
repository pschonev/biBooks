import { describe, expect, it } from "vitest";
import { assertValidAlignment } from "./alignment";
import {
  deleteSentences,
  editSentence,
  mergeSentences,
  restoreDeleted,
  skipEnd,
  skipStart,
  titleToChapter,
  unmarkChapter,
} from "./cleanup";
import { createHistory, historyReducer } from "./history";
import type { ProjectPair, SideState } from "./project";
import {
  alignmentAfter,
  canKeepAlignment,
  insertSentences,
  removeSentences,
} from "./remap";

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
    deleted: [],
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

describe("insertSentences", () => {
  const EDITED = { score: null, manual: true, approved: false };

  it("joins the pair when both neighbours belong to it", () => {
    const wide = [pair([0], [0]), pair([1, 2, 3], [1]), pair([4], [2])];
    const next = insertSentences(removeSentences(wide, "source", [2]), "source", [2]);
    expect(next[1]).toEqual({ source: [1, 2, 3], target: [1], ...EDITED });
    expect(next[2]).toEqual(pair([4], [2]));
    assertValidAlignment(next, 5, 3);
  });

  it("makes a new unmatched pair between pairs, after the pair before it", () => {
    const next = insertSentences(PAIRS, "source", [1]);
    expect(next.map((p) => p.source)).toEqual([[0], [1], [2, 3], [4], [5]]);
    expect(next[1]).toEqual({ source: [1], target: [], ...EDITED });
    expect(next[2].source).toEqual([2, 3]);
    assertValidAlignment(next, 6, 4);
  });

  it("works at the start and at the end", () => {
    const start = insertSentences(PAIRS, "source", [0]);
    expect(start[0]).toEqual({ source: [0], target: [], ...EDITED });
    assertValidAlignment(start, 6, 4);
    const end = insertSentences(PAIRS, "source", [5]);
    expect(end[end.length - 1]).toEqual({ source: [5], target: [], ...EDITED });
    assertValidAlignment(end, 6, 4);
  });

  it("works on the target side and for several lines", () => {
    const next = insertSentences(PAIRS, "target", [1, 2]);
    expect(next.map((p) => p.target)).toEqual([[0], [1], [2], [3], [], [4, 5]]);
    assertValidAlignment(next, 5, 6);
  });

  it("puts a restored first line in a new pair before the others", () => {
    const back = insertSentences(removeSentences(PAIRS, "target", [0]), "target", [0]);
    expect(back[0]).toEqual({ source: [], target: [0], ...EDITED });
    expect(back.map((p) => p.target)).toEqual([[0], [], [1], [], [2, 3]]);
    assertValidAlignment(back, 5, 4);
  });
});

describe("alignmentAfter with restores", () => {
  const before = side(5);

  it("follows a delete and the restore of the same lines", () => {
    const deleted = deleteSentences(before, [1, 2]);
    const restored = restoreDeleted(deleted, [0, 1]);
    const pairs = alignmentAfter(PAIRS, "source", before, deleted) ?? [];
    assertValidAlignment(pairs, 3, 4);
    const next = alignmentAfter(pairs, "source", deleted, restored);
    assertValidAlignment(next ?? [], 5, 4);
  });

  it("follows undo and redo of a delete", () => {
    const deleted = deleteSentences(before, [1, 2]);
    let history = historyReducer(createHistory(before), { type: "commit", next: deleted });
    const kept = alignmentAfter(PAIRS, "source", before, deleted) ?? [];
    history = historyReducer(history, { type: "undo" });
    const undone = alignmentAfter(kept, "source", deleted, history.present);
    assertValidAlignment(undone ?? [], 5, 4);
    history = historyReducer(history, { type: "redo" });
    const redone = alignmentAfter(undone ?? [], "source", before, history.present);
    assertValidAlignment(redone ?? [], 3, 4);
  });

  it("follows undo of a skip", () => {
    const skipped = skipEnd(skipStart(before, 1), 1);
    const kept = alignmentAfter(PAIRS, "source", before, skipped) ?? [];
    const undone = alignmentAfter(kept, "source", skipped, before);
    assertValidAlignment(undone ?? [], 5, 4);
  });

  it("follows a chapter title like a delete and removing its mark like a restore", () => {
    const titled = titleToChapter(before, [1, 2], "Part");
    const kept = alignmentAfter(PAIRS, "source", before, titled) ?? [];
    assertValidAlignment(kept, 3, 4);
    const unmarked = unmarkChapter(titled, 1);
    const back = alignmentAfter(kept, "source", titled, unmarked);
    assertValidAlignment(back ?? [], 5, 4);
  });

  it("follows undo and redo of a chapter title and of removing its mark", () => {
    const titled = titleToChapter(before, [1, 2], "Part");
    let history = historyReducer(createHistory(before), { type: "commit", next: titled });
    const kept = alignmentAfter(PAIRS, "source", before, titled) ?? [];
    history = historyReducer(history, { type: "undo" });
    const undone = alignmentAfter(kept, "source", titled, history.present) ?? [];
    assertValidAlignment(undone, 5, 4);
    history = historyReducer(history, { type: "redo" });
    const redone = alignmentAfter(undone, "source", before, history.present) ?? [];
    assertValidAlignment(redone, 3, 4);

    const unmarked = unmarkChapter(titled, 1);
    history = historyReducer(history, { type: "commit", next: unmarked });
    const restored = alignmentAfter(redone, "source", titled, unmarked) ?? [];
    history = historyReducer(history, { type: "undo" });
    const again = alignmentAfter(restored, "source", unmarked, history.present) ?? [];
    assertValidAlignment(again, 3, 4);
  });

  it("still gives up when undoing a merge", () => {
    const merged = mergeSentences(before, 0);
    expect(canKeepAlignment(merged, before)).toBe(false);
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

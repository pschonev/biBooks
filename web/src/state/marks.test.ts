import { describe, expect, it } from "vitest";
import { toEnginePairs } from "./alignment";
import {
  deleteSentences,
  editSentence,
  mergeSentences,
  restoreDeleted,
  skipEnd,
  skipStart,
  splitSentence,
  titleToChapter,
  unmarkChapter,
} from "./cleanup";
import type { Mark, SideState } from "./project";

const italic = (start: number, end: number): Mark => ["i", start, end, null];
const note = (at: number): Mark => ["note", at, at, "n1"];

const SIDE: SideState = {
  sentences: ["One word here.", "😀 two words.", "Three."],
  chapter_starts: [],
  cleanup: [],
  deleted: [],
  marks: [[italic(4, 8), note(14)], [italic(2, 5)], []],
  notes: { n1: [{ text: "A note.", marks: [] }] },
};

describe("formatting marks", () => {
  it("follow deleted, skipped and restored lines", () => {
    const deleted = deleteSentences(SIDE, [0]);
    expect(deleted.marks).toEqual([[italic(2, 5)], []]);
    const restored = restoreDeleted(deleted, [0]);
    expect(restored.marks).toEqual(SIDE.marks);
    expect(restored.notes).toBe(SIDE.notes);
    expect(skipStart(SIDE, 1).marks).toEqual([[italic(2, 5)], []]);
    expect(skipEnd(SIDE, 2).marks).toEqual([[italic(4, 8), note(14)]]);
    const none = deleteSentences(SIDE, [0, 1, 2]);
    expect(none.marks).toEqual([]);
    expect(restoreDeleted(none, [0, 1, 2]).marks).toEqual(SIDE.marks);
  });

  it("move with text that changes around them", () => {
    const earlier = editSentence(SIDE, 0, "Another word here.");
    expect(earlier.marks?.[0]).toEqual([italic(8, 12), note(18)]);
    const inside = editSentence(SIDE, 0, "One wooord here.");
    expect(inside.marks?.[0]).toEqual([italic(4, 10), note(16)]);
    const gone = editSentence(SIDE, 0, "One here.");
    expect(gone.marks?.[0]).toEqual([note(9)]);
  });

  it("are joined and split at code points", () => {
    const merged = mergeSentences(SIDE, 0);
    expect(merged.marks?.[0]).toEqual([italic(4, 8), note(14), italic(17, 20)]);
    const split = splitSentence(merged, 0, 14);
    expect(split.sentences).toEqual(SIDE.sentences);
    expect(split.marks).toEqual(SIDE.marks);
    expect(splitSentence(SIDE, 0, 6).marks?.slice(0, 2)).toEqual([
      [italic(4, 6)],
      [italic(0, 2), note(8)],
    ]);
  });

  it("stay with lines that become a chapter title and back", () => {
    const titled = titleToChapter(SIDE, [0], "");
    expect(titled.marks).toHaveLength(2);
    expect(titled.chapter_starts[0].line_marks).toEqual([[italic(4, 8), note(14)]]);
    const back = unmarkChapter(titled, 0);
    expect(back.marks?.[0]).toEqual([["p", 0, 0, null], italic(4, 8), note(14)]);
    expect(back.marks).toHaveLength(3);
  });

  it("are joined for the engine, and absent for projects without formatting", () => {
    const pairs = [
      { source: [0, 1], target: [0], score: 1, manual: false, approved: false },
    ];
    const [pair] = toEnginePairs(pairs, SIDE.sentences, ["x"], SIDE.marks);
    expect(pair.source_marks).toEqual([italic(4, 8), note(14), italic(17, 20)]);
    expect(pair.target_marks).toEqual([]);
    const plain: SideState = { ...SIDE, marks: undefined };
    expect(mergeSentences(plain, 0).marks).toBeUndefined();
  });
});

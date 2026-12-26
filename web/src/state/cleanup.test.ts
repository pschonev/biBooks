import { describe, expect, it } from "vitest";
import {
  deleteSentences,
  editSentence,
  markChapter,
  mergeSentences,
  restoreDeleted,
  skipEnd,
  skipStart,
  splitEdited,
  splitSentence,
  titleToChapter,
  unmarkChapter,
} from "./cleanup";
import { availability } from "./actions";
import { canRedo, canUndo, createHistory, historyReducer } from "./history";
import type { SideState } from "./project";

function side(count: number, starts: [number, string][] = []): SideState {
  return {
    sentences: Array.from({ length: count }, (_, i) => `s${i}`),
    chapter_starts: starts.map(([sentence_index, title]) => ({
      sentence_index,
      title,
    })),
    cleanup: [],
    deleted: [],
  };
}

function starts(state: SideState): [number, string][] {
  return state.chapter_starts.map((s) => [s.sentence_index, s.title]);
}

const BOOK = side(8, [
  [0, "Z"],
  [1, "A"],
  [3, "B"],
  [5, "C"],
  [7, "Y"],
]);

describe("skipStart and skipEnd", () => {
  it("match Python apply_cleaning when skipping both edges", () => {
    const cleaned = skipEnd(skipStart(BOOK, 1), 1);
    expect(cleaned.sentences).toEqual(["s1", "s2", "s3", "s4", "s5", "s6"]);
    expect(starts(cleaned)).toEqual([
      [0, "A"],
      [2, "B"],
      [4, "C"],
    ]);
    expect(cleaned.cleanup).toEqual([
      { type: "skip_start", n: 1 },
      { type: "skip_end", n: 1 },
    ]);
  });

  it("do nothing and record nothing for zero", () => {
    expect(skipStart(BOOK, 0)).toBe(BOOK);
    expect(skipEnd(BOOK, 0)).toBe(BOOK);
  });

  it("skipping more than available leaves nothing", () => {
    const cleaned = skipEnd(BOOK, 99);
    expect(cleaned.sentences).toEqual([]);
    expect(cleaned.chapter_starts).toEqual([]);
  });

  it("reject negative counts", () => {
    expect(() => skipStart(BOOK, -1)).toThrow(RangeError);
  });
});

describe("deleteSentences", () => {
  it("moves a deleted chapter start to the next kept sentence", () => {
    const cleaned = deleteSentences(BOOK, [3]);
    expect(cleaned.sentences).toEqual(["s0", "s1", "s2", "s4", "s5", "s6", "s7"]);
    expect(starts(cleaned)).toEqual([
      [0, "Z"],
      [1, "A"],
      [3, "B"],
      [4, "C"],
      [6, "Y"],
    ]);
  });

  it("keeps the later start when starts collapse onto one sentence", () => {
    const cleaned = deleteSentences(BOOK, [3, 4]);
    expect(cleaned.sentences).toEqual(["s0", "s1", "s2", "s5", "s6", "s7"]);
    expect(starts(cleaned)).toEqual([
      [0, "Z"],
      [1, "A"],
      [3, "C"],
      [5, "Y"],
    ]);
  });

  it("drops a start that has no following sentence", () => {
    const cleaned = deleteSentences(BOOK, [6, 7]);
    expect(starts(cleaned).map(([, title]) => title)).toEqual(["Z", "A", "B", "C"]);
  });

  it("deduplicates and sorts the recorded indices", () => {
    const cleaned = deleteSentences(BOOK, [5, 2, 5]);
    expect(cleaned.cleanup).toEqual([{ type: "delete_sentences", indices: [2, 5] }]);
  });

  it("does not change the original state", () => {
    deleteSentences(BOOK, [0]);
    expect(BOOK.sentences).toHaveLength(8);
    expect(BOOK.cleanup).toEqual([]);
  });

  it("returns the same state for an empty selection and rejects bad indices", () => {
    expect(deleteSentences(BOOK, [])).toBe(BOOK);
    expect(() => deleteSentences(BOOK, [8])).toThrow(RangeError);
  });
});

describe("deleted lines", () => {
  function lines(state: SideState): [number, string][] {
    return state.deleted.map((d) => [d.position, d.text]);
  }

  it("keeps deleted lines with the number of kept lines before them", () => {
    const cleaned = deleteSentences(BOOK, [1, 2, 5]);
    expect(lines(cleaned)).toEqual([
      [1, "s1"],
      [1, "s2"],
      [3, "s5"],
    ]);
    expect(lines(deleteSentences(cleaned, [0]))).toEqual([
      [0, "s0"],
      [0, "s1"],
      [0, "s2"],
      [2, "s5"],
    ]);
  });

  it("records skipped lines in reading order", () => {
    const cleaned = skipEnd(skipStart(BOOK, 2), 2);
    expect(lines(cleaned)).toEqual([
      [0, "s0"],
      [0, "s1"],
      [4, "s6"],
      [4, "s7"],
    ]);
  });

  it("keeps reading order when a later delete lands at the same position", () => {
    const first = deleteSentences(BOOK, [2]);
    const second = deleteSentences(first, [2]);
    expect(lines(second)).toEqual([
      [2, "s2"],
      [2, "s3"],
    ]);
  });

  it("restores lines at their original place and records their new indices", () => {
    const cleaned = deleteSentences(BOOK, [1, 2, 5]);
    const back = restoreDeleted(cleaned, [0, 1, 2]);
    expect(back.sentences).toEqual(BOOK.sentences);
    expect(back.deleted).toEqual([]);
    expect(back.cleanup[back.cleanup.length - 1]).toEqual({
      type: "restore_sentences",
      indices: [1, 2, 5],
    });
  });

  it("restores some lines and shifts the rest", () => {
    const cleaned = deleteSentences(BOOK, [1, 2, 5]);
    const back = restoreDeleted(cleaned, [1]);
    expect(back.sentences).toEqual(["s0", "s2", "s3", "s4", "s6", "s7"]);
    expect(lines(back)).toEqual([
      [1, "s1"],
      [4, "s5"],
    ]);
    const rest = restoreDeleted(back, [0]);
    expect(rest.sentences).toEqual(["s0", "s1", "s2", "s3", "s4", "s6", "s7"]);
    expect(lines(rest)).toEqual([[5, "s5"]]);
  });

  it("round-trips chapter starts that survived the delete", () => {
    const back = restoreDeleted(deleteSentences(BOOK, [2]), [0]);
    expect(back.sentences).toEqual(BOOK.sentences);
    expect(starts(back)).toEqual(starts(BOOK));
  });

  it("keeps the starts that a delete moved onto the next line", () => {
    const back = restoreDeleted(deleteSentences(BOOK, [1, 2, 5]), [0, 1, 2]);
    expect(starts(back)).toEqual([
      [0, "Z"],
      [3, "B"],
      [6, "C"],
      [7, "Y"],
    ]);
  });

  it("does not list the lines of a chapter title as deleted", () => {
    const next = titleToChapter(BOOK, [1, 2, 3], "");
    expect(next.deleted).toEqual([]);
  });

  it("moves earlier deleted lines when a chapter title is removed before them", () => {
    const cleaned = deleteSentences(BOOK, [6]);
    const next = titleToChapter(cleaned, [1, 2], "");
    expect(lines(next)).toEqual([[4, "s6"]]);
    const before = titleToChapter(deleteSentences(BOOK, [0]), [2, 3], "");
    expect(lines(before)).toEqual([[0, "s0"]]);
  });

  it("returns the same state for no choice and rejects unknown lines", () => {
    const cleaned = deleteSentences(BOOK, [1]);
    expect(restoreDeleted(cleaned, [])).toBe(cleaned);
    expect(() => restoreDeleted(cleaned, [1])).toThrow(RangeError);
  });

  it("adjusts positions when lines are merged or split", () => {
    const cleaned = deleteSentences(side(5), [3]);
    expect(lines(mergeSentences(cleaned, 0))).toEqual([[2, "s3"]]);
    expect(lines(mergeSentences(cleaned, 1))).toEqual([[2, "s3"]]);
    expect(lines(mergeSentences(cleaned, 2))).toEqual([[3, "s3"]]);
    const text: SideState = { ...cleaned, sentences: ["a b", "s1", "s2", "s4"] };
    expect(lines(splitSentence(text, 0, 1))).toEqual([[4, "s3"]]);
    expect(lines(splitSentence(text, 3, 1))).toEqual([[3, "s3"]]);
  });
});

describe("editSentence", () => {
  it("replaces the text, trims it and keeps chapter starts", () => {
    const edited = editSentence(BOOK, 3, "  new text ");
    expect(edited.sentences[3]).toBe("new text");
    expect(starts(edited)).toEqual(starts(BOOK));
    expect(edited.cleanup).toEqual([
      { type: "edit_sentence", index: 3, text: "new text" },
    ]);
  });

  it("ignores unchanged text and rejects empty text", () => {
    expect(editSentence(BOOK, 3, "s3")).toBe(BOOK);
    expect(() => editSentence(BOOK, 3, "   ")).toThrow(RangeError);
  });
});

describe("mergeSentences", () => {
  it("joins with the next line and keeps the first line's start", () => {
    const merged = mergeSentences(BOOK, 0);
    expect(merged.sentences.slice(0, 2)).toEqual(["s0 s1", "s2"]);
    expect(starts(merged)).toEqual([
      [0, "Z"],
      [2, "B"],
      [4, "C"],
      [6, "Y"],
    ]);
    expect(merged.cleanup).toEqual([{ type: "merge_sentences", index: 0 }]);
  });

  it("drops the second line's start and shifts later ones", () => {
    const merged = mergeSentences(BOOK, 2);
    expect(merged.sentences).toHaveLength(7);
    expect(starts(merged)).toEqual([
      [0, "Z"],
      [1, "A"],
      [4, "C"],
      [6, "Y"],
    ]);
  });

  it("rejects merging the last line", () => {
    expect(() => mergeSentences(BOOK, 7)).toThrow(RangeError);
  });
});

describe("splitSentence", () => {
  const sentence: SideState = {
    sentences: ["Hello there. General Kenobi.", "next"],
    chapter_starts: [
      { sentence_index: 0, title: "One" },
      { sentence_index: 1, title: "Two" },
    ],
    cleanup: [],
    deleted: [],
  };

  it("splits at the cursor, keeps the start on the first part and shifts later ones", () => {
    const split = splitSentence(sentence, 0, 13);
    expect(split.sentences).toEqual(["Hello there.", "General Kenobi.", "next"]);
    expect(starts(split)).toEqual([
      [0, "One"],
      [2, "Two"],
    ]);
    expect(split.cleanup).toEqual([{ type: "split_sentence", index: 0, at: 13 }]);
  });

  it("counts characters, not UTF-16 units", () => {
    const emoji: SideState = { ...sentence, sentences: ["😀😀 tail"], chapter_starts: [] };
    expect(splitSentence(emoji, 0, 2).sentences).toEqual(["😀😀", "tail"]);
  });

  it("rejects positions that leave an empty part", () => {
    expect(() => splitSentence(sentence, 0, 0)).toThrow(RangeError);
    expect(() => splitSentence(sentence, 0, 28)).toThrow(RangeError);
  });

  it("splitEdited records the edit before the split", () => {
    const split = splitEdited(sentence, 1, { text: "next one", marks: [], notes: {} }, 4);
    expect(split.sentences).toEqual(["Hello there. General Kenobi.", "next", "one"]);
    expect(split.cleanup.map((step) => step.type)).toEqual([
      "edit_sentence",
      "split_sentence",
    ]);
  });
});

describe("chapter marks", () => {
  it("marks a line with a title, replacing an existing mark", () => {
    const marked = markChapter(BOOK, 3, "New");
    expect(starts(marked)).toContainEqual([3, "New"]);
    expect(marked.chapter_starts).toHaveLength(BOOK.chapter_starts.length);
    expect(marked.cleanup).toEqual([{ type: "mark_chapter", index: 3, title: "New" }]);
  });

  it("starts a chapter on a plain line with a typed title and removes no lines", () => {
    const marked = markChapter(BOOK, 2, " Bela ");
    expect(marked.sentences).toEqual(BOOK.sentences);
    expect(starts(marked)).toContainEqual([2, "Bela"]);
    expect(marked.cleanup).toEqual([{ type: "mark_chapter", index: 2, title: "Bela" }]);
  });

  it("defaults the title to the line text and keeps starts sorted", () => {
    const marked = markChapter(BOOK, 2, "  ");
    expect(marked.chapter_starts.map((s) => s.sentence_index)).toEqual([0, 1, 2, 3, 5, 7]);
    expect(marked.chapter_starts[2].title).toBe("s2");
  });

  it("removes a mark and ignores lines that are not marked", () => {
    const unmarked = unmarkChapter(BOOK, 3);
    expect(unmarked.chapter_starts.map((s) => s.sentence_index)).toEqual([0, 1, 5, 7]);
    expect(unmarked.cleanup).toEqual([{ type: "unmark_chapter", index: 3 }]);
    expect(unmarkChapter(BOOK, 2)).toBe(BOOK);
  });
});

describe("titleToChapter", () => {
  it("deletes the lines and starts a chapter named after them on the next line", () => {
    const next = titleToChapter(BOOK, [1, 2, 3], "");
    expect(next.sentences).toEqual(["s0", "s4", "s5", "s6", "s7"]);
    expect(starts(next)).toEqual([
      [0, "Z"],
      [1, "s1 s2 s3"],
      [2, "C"],
      [4, "Y"],
    ]);
    expect(next.chapter_starts[1].lines).toEqual(["s1", "s2", "s3"]);
    expect(next.cleanup).toEqual([
      { type: "title_chapter", indices: [1, 2, 3], title: "s1 s2 s3" },
    ]);
    expect(next.deleted).toEqual([]);
  });

  it("puts the title lines back before the chapter's first line when the mark is removed", () => {
    const titled = titleToChapter(BOOK, [1, 2, 3], "Part");
    const back = unmarkChapter(titled, 1);
    expect(back.sentences).toEqual(BOOK.sentences);
    expect(starts(back)).toEqual([
      [0, "Z"],
      [5, "C"],
      [7, "Y"],
    ]);
    expect(back.cleanup[back.cleanup.length - 1]).toEqual({
      type: "unmark_chapter",
      index: 1,
      restored: 3,
    });
  });

  it("restores the heading lines of an automatically detected chapter", () => {
    const extracted: SideState = {
      ...side(4),
      sentences: ["Body one.", "Body two.", "Body three.", "Body four."],
      chapter_starts: [
        { sentence_index: 0, title: "One", lines: ["Chapter One."] },
        { sentence_index: 2, title: "Two", lines: ["Chapter Two.", "The Sequel."] },
      ],
    };
    const back = unmarkChapter(extracted, 2);
    expect(back.sentences).toEqual([
      "Body one.",
      "Body two.",
      "Chapter Two.",
      "The Sequel.",
      "Body three.",
      "Body four.",
    ]);
    expect(starts(back)).toEqual([[0, "One"]]);
  });

  it("keeps deleted lines in place around the reinserted title lines", () => {
    const titled = titleToChapter(deleteSentences(BOOK, [0, 7]), [1, 2], "Part");
    expect(titled.deleted.map((d) => [d.position, d.text])).toEqual([
      [0, "s0"],
      [4, "s7"],
    ]);
    const back = unmarkChapter(titled, 1);
    expect(back.sentences).toEqual(["s1", "s2", "s3", "s4", "s5", "s6"]);
    expect(back.deleted.map((d) => [d.position, d.text])).toEqual([
      [0, "s0"],
      [6, "s7"],
    ]);
  });

  it("keeps the title lines when a chapter is renamed and removes plain marks without touching the text", () => {
    const marked = markChapter(titleToChapter(BOOK, [1], "Part"), 1, "Renamed");
    expect(marked.chapter_starts.find((s) => s.sentence_index === 1)?.lines).toEqual(["s1"]);
    expect(unmarkChapter(side(3, [[1, "x"]]), 1).sentences).toEqual(["s0", "s1", "s2"]);
  });

  it("uses an edited title and replaces a start that was already on the next line", () => {
    const next = titleToChapter(BOOK, [2], "Part One");
    expect(starts(next)).toContainEqual([2, "Part One"]);
    expect(next.chapter_starts.filter((s) => s.sentence_index === 2)).toHaveLength(1);
  });

  it("rejects gaps and a selection at the very end", () => {
    expect(() => titleToChapter(BOOK, [1, 3], "x")).toThrow(RangeError);
    expect(() => titleToChapter(BOOK, [7], "x")).toThrow(RangeError);
    expect(() => titleToChapter(BOOK, [], "x")).toThrow(RangeError);
  });

  it("is only available for contiguous lines with a line after them", () => {
    expect(availability(BOOK, [1, 2]).chapter).toBe(true);
    expect(availability(BOOK, [1, 3]).chapter).toBe(false);
    expect(availability(BOOK, [6, 7]).chapter).toBe(false);
    expect(availability(BOOK, []).chapter).toBe(false);
  });

  it("offers a chapter start only for one line that does not start a chapter yet", () => {
    expect(availability(BOOK, [2]).startHere).toBe(true);
    expect(availability(BOOK, [3]).startHere).toBe(false);
    expect(availability(BOOK, [1, 2]).startHere).toBe(false);
    expect(availability(BOOK, []).startHere).toBe(false);
  });
});

describe("history", () => {
  it("undoes and redoes unlimited steps", () => {
    let history = createHistory(BOOK);
    const first = deleteSentences(history.present, [0]);
    history = historyReducer(history, { type: "commit", next: first });
    const second = mergeSentences(history.present, 0);
    history = historyReducer(history, { type: "commit", next: second });
    expect(history.present.cleanup).toHaveLength(2);

    history = historyReducer(history, { type: "undo" });
    expect(history.present).toBe(first);
    history = historyReducer(history, { type: "undo" });
    expect(history.present).toBe(BOOK);
    expect(canUndo(history)).toBe(false);

    history = historyReducer(history, { type: "redo" });
    history = historyReducer(history, { type: "redo" });
    expect(history.present).toBe(second);
    expect(canRedo(history)).toBe(false);
  });

  it("clears the redo stack on a new edit and ignores no-op commits", () => {
    let history = createHistory(BOOK);
    history = historyReducer(history, { type: "commit", next: skipStart(BOOK, 1) });
    history = historyReducer(history, { type: "undo" });
    expect(canRedo(history)).toBe(true);
    expect(historyReducer(history, { type: "commit", next: history.present })).toBe(
      history,
    );
    history = historyReducer(history, { type: "commit", next: skipEnd(BOOK, 1) });
    expect(canRedo(history)).toBe(false);
  });

  it("undo and redo on an empty stack change nothing", () => {
    const history = createHistory(BOOK);
    expect(historyReducer(history, { type: "undo" })).toBe(history);
    expect(historyReducer(history, { type: "redo" })).toBe(history);
  });

  it("restores the cleanup record together with the text on undo", () => {
    let history = createHistory(BOOK);
    history = historyReducer(history, { type: "commit", next: skipStart(BOOK, 2) });
    history = historyReducer(history, { type: "undo" });
    expect(history.present.cleanup).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import {
  deleteSentences,
  editSentence,
  markChapter,
  mergeSentences,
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
    const split = splitEdited(sentence, 1, "next one", 4);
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
    expect(next.cleanup.map((step) => step.type)).toEqual([
      "delete_sentences",
      "mark_chapter",
    ]);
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

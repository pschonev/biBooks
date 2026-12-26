import { describe, expect, it } from "vitest";
import { editLine, splitEdited } from "./cleanup";
import {
  isFormatted,
  joinParagraphs,
  newNoteId,
  segmentsOf,
  splitParagraphs,
  toCodePoint,
  toggleFormat,
} from "./format";
import { editMarks } from "./marks";
import type { Mark, SideState } from "./project";

const mark = (kind: "i" | "b" | "sup" | "sub", start: number, end: number): Mark => [
  kind,
  start,
  end,
  null,
];
const PLAIN: SideState = {
  sentences: ["One word here.", "Two."],
  chapter_starts: [],
  cleanup: [],
  deleted: [],
};

describe("toggleFormat", () => {
  it("adds, extends and joins ranges", () => {
    const once = toggleFormat([], "i", 2, 5);
    expect(once).toEqual([mark("i", 2, 5)]);
    expect(toggleFormat(once, "i", 5, 8)).toEqual([mark("i", 2, 8)]);
    const apart = [mark("i", 0, 2), mark("i", 6, 8)];
    expect(toggleFormat(apart, "i", 1, 7)).toEqual([mark("i", 0, 8)]);
  });

  it("removes only the selected part", () => {
    expect(toggleFormat([mark("i", 0, 9)], "i", 3, 5)).toEqual([
      mark("i", 0, 3),
      mark("i", 5, 9),
    ]);
  });

  it("leaves other formats alone but swaps superscript and subscript", () => {
    expect(toggleFormat([mark("b", 0, 4)], "i", 0, 4)).toHaveLength(2);
    expect(toggleFormat([mark("sup", 0, 4)], "sub", 0, 4)).toEqual([mark("sub", 0, 4)]);
  });

  it("does nothing without a selection", () => {
    expect(toggleFormat([mark("i", 0, 9)], "i", 3, 3)).toEqual([mark("i", 0, 9)]);
    expect(isFormatted([mark("i", 0, 9)], "i", 3, 3)).toBe(false);
  });
});

describe("text fields", () => {
  it("count code points", () => {
    expect(toCodePoint("😀 a", 2)).toBe(1);
  });

  it("do not format text typed right before a formatted word", () => {
    expect(editMarks([mark("i", 4, 8)], "One word", "One newword")).toEqual([
      mark("i", 7, 11),
    ]);
  });

  it("turn note paragraphs into lines and back", () => {
    const paragraphs = [
      { text: "First 😀 one.", marks: [mark("i", 0, 5)] },
      { text: "Second one.", marks: [mark("b", 7, 10)] },
    ];
    const joined = joinParagraphs(paragraphs);
    expect(joined.text).toBe("First 😀 one.\nSecond one.");
    expect(splitParagraphs(joined)).toEqual(paragraphs);
    expect(splitParagraphs({ text: " \n ", marks: [] })).toEqual([]);
  });

  it("show segments with their formats and notes", () => {
    const segments = segmentsOf("One word", [
      mark("i", 4, 8),
      ["note", 3, 3, "n1"],
    ]);
    expect(segments.map((s) => s.text)).toEqual(["One", " ", "word", ""]);
    expect(segments[1].points).toHaveLength(1);
    expect([...segments[2].kinds]).toEqual(["i"]);
  });
});

describe("editLine", () => {
  const note = (id: string, at: number): Mark => ["note", at, at, id];
  const body = [{ text: "Explained.", marks: [] }];

  it("adds formatting and a footnote to a text without any, in one step", () => {
    const next = editLine(PLAIN, 0, {
      text: "  One word here. ",
      marks: [mark("i", 6, 10), note("u1", 16)],
      notes: { u1: body },
    });
    expect(next.sentences).toBe(PLAIN.sentences);
    expect(next.marks).toEqual([[mark("i", 4, 8), note("u1", 14)], []]);
    expect(next.notes).toEqual({ u1: body });
    expect(next.cleanup).toHaveLength(1);
  });

  it("changes a footnote and drops empty ones", () => {
    const side = { ...PLAIN, marks: [[note("n1", 3)], []], notes: { n1: body } };
    const changed = [{ text: "Better.", marks: [] }];
    const draft = { text: "One word here.", marks: [note("n1", 3)] };
    expect(editLine(side, 0, { ...draft, notes: { n1: changed } }).notes).toEqual({
      n1: changed,
    });
    expect(editLine(side, 0, { ...draft, notes: { n1: [] } }).marks).toEqual([[], []]);
    expect(editLine(side, 0, { ...draft, notes: { n1: body } })).toBe(side);
  });

  it("keeps formatting when an edited line is split", () => {
    const next = splitEdited(
      PLAIN,
      0,
      { text: "One word here.", marks: [mark("i", 4, 13)], notes: {} },
      8,
    );
    expect(next.sentences).toEqual(["One word", "here.", "Two."]);
    expect(next.marks).toEqual([[mark("i", 4, 8)], [mark("i", 0, 4)], []]);
  });

  it("never reuses a note name", () => {
    expect(newNoteId({ u1: body }, { u2: body })).toBe("u3");
  });
});

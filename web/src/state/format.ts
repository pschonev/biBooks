import { shiftMarks, splitMarks, textLength } from "./marks";
import type { Mark, MarkKind, Notes, RichText, SideState } from "./project";

export type FormatKind = Exclude<MarkKind, "br" | "note" | "p" | "h">;

export interface LineDraft extends RichText {
  notes: Notes;
}

export interface Segment {
  text: string;
  start: number;
  kinds: ReadonlySet<MarkKind>;
  points: Mark[];
}

const EXCLUSIVE: Partial<Record<FormatKind, FormatKind>> = { sup: "sub", sub: "sup" };

/** Convert a text field position (UTF-16) to a code point offset. */
export function toCodePoint(text: string, position: number): number {
  return textLength(text.slice(0, position));
}

export function isFormatted(
  marks: readonly Mark[],
  kind: FormatKind,
  start: number,
  end: number,
): boolean {
  if (start >= end) return false;
  let covered = start;
  const ranges = marks
    .filter(([k, a, b]) => k === kind && b > start && a < end)
    .sort((a, b) => a[1] - b[1]);
  for (const [, a, b] of ranges) {
    if (a > covered) return false;
    covered = Math.max(covered, b);
  }
  return covered >= end;
}

function without(
  marks: readonly Mark[],
  kind: FormatKind,
  start: number,
  end: number,
): Mark[] {
  return marks.flatMap((mark): Mark[] => {
    const [k, a, b, note] = mark;
    if (k !== kind || b <= start || a >= end) return [mark];
    const rest: Mark[] = [];
    if (a < start) rest.push([k, a, start, note]);
    if (b > end) rest.push([k, end, b, note]);
    return rest;
  });
}

function withFormat(
  marks: readonly Mark[],
  kind: FormatKind,
  start: number,
  end: number,
): Mark[] {
  let from = start;
  let to = end;
  const others: Mark[] = [];
  for (const mark of [...marks].sort((a, b) => a[1] - b[1])) {
    const [k, a, b] = mark;
    if (k === kind && a <= to && b >= from) {
      from = Math.min(from, a);
      to = Math.max(to, b);
    } else others.push(mark);
  }
  return [...others, [kind, from, to, null]];
}

/** Switch a format off if the whole range has it, else on. */
export function toggleFormat(
  marks: readonly Mark[],
  kind: FormatKind,
  start: number,
  end: number,
): Mark[] {
  if (start >= end) return [...marks];
  if (isFormatted(marks, kind, start, end)) return without(marks, kind, start, end);
  const opposite = EXCLUSIVE[kind];
  const base = opposite === undefined ? marks : without(marks, opposite, start, end);
  return withFormat(base, kind, start, end);
}

export function noteIds(marks: readonly Mark[]): string[] {
  const placed = marks.filter(([kind]) => kind === "note").sort((a, b) => a[1] - b[1]);
  return [...new Set(placed.flatMap(([, , , note]) => (note === null ? [] : [note])))];
}

export function newNoteId(...taken: Notes[]): string {
  let number = 1;
  while (taken.some((notes) => `u${number}` in notes)) number += 1;
  return `u${number}`;
}

/** The paragraphs of a note as one text with a line break between them. */
export function joinParagraphs(paragraphs: readonly RichText[]): RichText {
  let text = "";
  const marks: Mark[] = [];
  paragraphs.forEach((paragraph, i) => {
    if (i > 0) text += "\n";
    marks.push(...shiftMarks(paragraph.marks, textLength(text)));
    text += paragraph.text;
  });
  return { text, marks };
}

export function trimRich({ text, marks }: RichText): RichText {
  const trimmed = text.trim();
  const start = textLength(text) - textLength(text.trimStart());
  const end = start + textLength(trimmed);
  return { text: trimmed, marks: splitMarks(marks, start, end, textLength(text))[0] };
}

export function splitParagraphs({ text, marks }: RichText): RichText[] {
  const paragraphs: RichText[] = [];
  let rest: RichText = { text, marks };
  for (;;) {
    const cut = rest.text.indexOf("\n");
    if (cut < 0) break;
    const at = toCodePoint(rest.text, cut);
    const [first, second] = splitMarks(rest.marks, 0, at, at + 1);
    paragraphs.push({ text: rest.text.slice(0, cut), marks: first });
    rest = { text: rest.text.slice(cut + 1), marks: second };
  }
  return [...paragraphs, rest].map(trimRich).filter((p) => p.text !== "");
}

/** Store a line's formatting and notes; references to notes without text are dropped. */
export function applyFormat(side: SideState, index: number, draft: LineDraft): SideState {
  const isEmpty = (note: string | null) =>
    note !== null && draft.notes[note]?.length === 0;
  const marks = draft.marks.filter(([, , , note]) => !isEmpty(note));
  const kept = Object.entries(draft.notes).filter(([, body]) => body.length > 0);
  const before = side.marks?.length ? side.marks : side.sentences.map((): Mark[] => []);
  return {
    ...side,
    marks: before.with(index, marks),
    notes: { ...side.notes, ...Object.fromEntries(kept) },
  };
}

/** Pieces of a text with the same formatting, for display. */
export function segmentsOf(text: string, marks: readonly Mark[]): Segment[] {
  const chars = Array.from(text);
  const edges = new Set([0, chars.length]);
  for (const [, start, end] of marks) edges.add(start).add(end);
  const cuts = [...edges]
    .filter((e) => e >= 0 && e <= chars.length)
    .sort((a, b) => a - b);
  return cuts.map((start, i) => ({
    text: chars.slice(start, cuts[i + 1] ?? start).join(""),
    start,
    kinds: new Set(marks.filter(([, a, b]) => a <= start && start < b).map(([k]) => k)),
    points: marks.filter(([k, a]) => a === start && (k === "note" || k === "br")),
  }));
}

import { type LineDraft, applyFormat, noteIds, trimRich } from "./format";
import {
  editMarks,
  hasMarks,
  joinMarks,
  marksAt,
  splitMarks,
  textLength,
  titleMarks,
} from "./marks";
import type {
  ChapterStart,
  CleanupStep,
  DeletedLine,
  Mark,
  SideState,
} from "./project";

export function lowerBound(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] < value) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function range(start: number, stop: number): number[] {
  return Array.from({ length: Math.max(stop - start, 0) }, (_, i) => start + i);
}

function assertIndex(side: SideState, index: number): void {
  if (!Number.isInteger(index) || index < 0 || index >= side.sentences.length) {
    throw new RangeError(`Line ${index + 1} does not exist`);
  }
}

function assertCount(count: number): void {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError("The number of lines must not be negative");
  }
}

function withStep(
  side: SideState,
  step: CleanupStep,
  changes: Partial<SideState>,
): SideState {
  return { ...side, ...changes, cleanup: [...side.cleanup, step] };
}

function changedMarks(
  side: SideState,
  change: (marks: Mark[][]) => Mark[][],
): Partial<SideState> {
  return hasMarks(side) ? { marks: change(side.marks ?? []) } : {};
}

function deletedLine(side: SideState, index: number, position: number): DeletedLine {
  const marks = marksAt(side, index);
  const line = { position, text: side.sentences[index] };
  return marks.length === 0 ? line : { ...line, marks };
}

function sortedStarts(starts: readonly ChapterStart[]): ChapterStart[] {
  return [...starts].sort((a, b) => a.sentence_index - b.sentence_index);
}

function remapToKept(
  starts: readonly ChapterStart[],
  kept: readonly number[],
): ChapterStart[] {
  const moved = new Map<number, ChapterStart>();
  for (const start of sortedStarts(starts)) {
    const index = lowerBound(kept, start.sentence_index);
    if (index < kept.length) moved.set(index, start);
  }
  return [...moved]
    .sort(([a], [b]) => a - b)
    .map(([sentence_index, start]) => ({ ...start, sentence_index }));
}

function shiftedDeleted(line: DeletedLine, doomed: readonly number[]): DeletedLine {
  return { ...line, position: line.position - lowerBound(doomed, line.position) };
}

function deletedAfter(side: SideState, doomed: readonly number[]): DeletedLine[] {
  const earlier = side.deleted.map((line) => ({
    order: line.position - 0.5,
    line: shiftedDeleted(line, doomed),
  }));
  const fresh = doomed.map((index) => ({
    order: index,
    line: deletedLine(side, index, index - lowerBound(doomed, index)),
  }));
  return [...earlier, ...fresh]
    .sort((a, b) => a.order - b.order)
    .map((entry) => entry.line);
}

export function deleteSentences(
  side: SideState,
  indices: readonly number[],
): SideState {
  const doomed = [...new Set(indices)].sort((a, b) => a - b);
  for (const index of doomed) assertIndex(side, index);
  if (doomed.length === 0) return side;
  const drop = new Set(doomed);
  const kept = side.sentences.flatMap((_, i) => (drop.has(i) ? [] : [i]));
  return withStep(
    side,
    { type: "delete_sentences", indices: doomed },
    {
      sentences: kept.map((i) => side.sentences[i]),
      ...changedMarks(side, (marks) => kept.map((i) => marks[i])),
      chapter_starts: remapToKept(side.chapter_starts, kept),
      deleted: deletedAfter(side, doomed),
    },
  );
}

export function skipStart(side: SideState, count: number): SideState {
  assertCount(count);
  if (count === 0) return side;
  const doomed = range(0, Math.min(count, side.sentences.length));
  return withStep(
    side,
    { type: "skip_start", n: count },
    {
      sentences: side.sentences.slice(count),
      ...changedMarks(side, (marks) => marks.slice(count)),
      chapter_starts: sortedStarts(side.chapter_starts)
        .filter((s) => s.sentence_index >= count)
        .map((s) => ({ ...s, sentence_index: s.sentence_index - count })),
      deleted: deletedAfter(side, doomed),
    },
  );
}

export function skipEnd(side: SideState, count: number): SideState {
  assertCount(count);
  if (count === 0) return side;
  const stop = Math.max(side.sentences.length - count, 0);
  return withStep(
    side,
    { type: "skip_end", n: count },
    {
      sentences: side.sentences.slice(0, stop),
      ...changedMarks(side, (marks) => marks.slice(0, stop)),
      chapter_starts: sortedStarts(side.chapter_starts).filter(
        (s) => s.sentence_index < stop,
      ),
      deleted: deletedAfter(side, range(stop, side.sentences.length)),
    },
  );
}

export function restoreDeleted(
  side: SideState,
  which: readonly number[],
): SideState {
  const chosen = [...new Set(which)].sort((a, b) => a - b);
  for (const a of chosen) {
    if (!Number.isInteger(a) || a < 0 || a >= side.deleted.length) {
      throw new RangeError(`Deleted line ${a + 1} does not exist`);
    }
  }
  if (chosen.length === 0) return side;
  const restored = chosen.map((a) => side.deleted[a]);
  const positions = restored.map((line) => line.position);
  const front: string[] = [];
  const frontMarks: Mark[][] = [];
  let next = 0;
  for (const line of restored) {
    while (next < line.position) {
      frontMarks.push(marksAt(side, next));
      front.push(side.sentences[next++]);
    }
    frontMarks.push(line.marks ?? []);
    front.push(line.text);
  }
  const picked = new Set(chosen);
  return withStep(
    side,
    {
      type: "restore_sentences",
      indices: restored.map((line, j) => line.position + j),
    },
    {
      sentences: front.concat(side.sentences.slice(next)),
      ...(hasMarks(side) || restored.some((line) => line.marks !== undefined)
        ? { marks: frontMarks.concat((side.marks ?? []).slice(next)) }
        : {}),
      chapter_starts: side.chapter_starts.map((s) => ({
        ...s,
        sentence_index:
          s.sentence_index + lowerBound(positions, s.sentence_index + 1),
      })),
      deleted: side.deleted.flatMap((line, a) =>
        picked.has(a)
          ? []
          : [{ ...line, position: line.position + lowerBound(chosen, a) }],
      ),
    },
  );
}

export function editSentence(
  side: SideState,
  index: number,
  text: string,
): SideState {
  assertIndex(side, index);
  const next = text.trim();
  if (next === "") throw new RangeError("A line cannot be empty");
  if (next === side.sentences[index]) return side;
  return withStep(
    side,
    { type: "edit_sentence", index, text: next },
    {
      sentences: side.sentences.with(index, next),
      ...changedMarks(side, (marks) =>
        marks.with(index, editMarks(marks[index], side.sentences[index], next)),
      ),
    },
  );
}

export function mergeSentences(side: SideState, index: number): SideState {
  assertIndex(side, index);
  if (index + 1 >= side.sentences.length) {
    throw new RangeError("There is no next line to merge with");
  }
  const merged = `${side.sentences[index]} ${side.sentences[index + 1]}`;
  const starts = side.chapter_starts
    .filter((s) => s.sentence_index !== index + 1)
    .map((s) =>
      s.sentence_index > index + 1
        ? { ...s, sentence_index: s.sentence_index - 1 }
        : s,
    );
  return withStep(
    side,
    { type: "merge_sentences", index },
    {
      sentences: side.sentences.toSpliced(index, 2, merged),
      ...changedMarks(side, (marks) =>
        marks.toSpliced(index, 2, joinMarks(side.sentences, marks, [index, index + 1])),
      ),
      chapter_starts: starts,
      deleted: side.deleted.map((line) =>
        line.position > index + 1 ? { ...line, position: line.position - 1 } : line,
      ),
    },
  );
}

export function splitSentence(
  side: SideState,
  index: number,
  at: number,
): SideState {
  assertIndex(side, index);
  const chars = Array.from(side.sentences[index]);
  const first = chars.slice(0, at).join("").trim();
  const second = chars.slice(at).join("").trim();
  if (!Number.isInteger(at) || at <= 0 || at >= chars.length || !first || !second) {
    throw new RangeError("Place the cursor inside the text to split the line");
  }
  const firstStart = chars.findIndex((c) => c.trim() !== "");
  const secondStart = chars.length - textLength(chars.slice(at).join("").trimStart());
  const starts = side.chapter_starts.map((s) =>
    s.sentence_index > index ? { ...s, sentence_index: s.sentence_index + 1 } : s,
  );
  return withStep(
    side,
    { type: "split_sentence", index, at },
    {
      sentences: side.sentences.toSpliced(index, 1, first, second),
      ...changedMarks(side, (marks) =>
        marks.toSpliced(
          index,
          1,
          ...splitMarks(
            marks[index],
            firstStart,
            firstStart + textLength(first),
            secondStart,
          ),
        ),
      ),
      chapter_starts: starts,
      deleted: side.deleted.map((line) =>
        line.position > index ? { ...line, position: line.position + 1 } : line,
      ),
    },
  );
}

/** Replace a line together with its formatting and footnotes, as one step. */
export function editLine(side: SideState, index: number, draft: LineDraft): SideState {
  assertIndex(side, index);
  const line = trimRich(draft);
  const edited = editSentence(side, index, line.text);
  const before = {
    marks: marksAt(side, index),
    notes: noteIds(marksAt(side, index)).map((id) => side.notes?.[id] ?? []),
  };
  const after = {
    marks: line.marks,
    notes: noteIds(line.marks).map((id) => draft.notes[id] ?? []),
  };
  if (JSON.stringify(before) === JSON.stringify(after)) return edited;
  const formatted = applyFormat(edited, index, { ...line, notes: draft.notes });
  return edited === side
    ? withStep(formatted, { type: "edit_sentence", index, text: line.text }, {})
    : formatted;
}

export function splitEdited(
  side: SideState,
  index: number,
  draft: LineDraft,
  cursor: number,
): SideState {
  const leading = draft.text.length - draft.text.trimStart().length;
  const text = draft.text.trim();
  const inside = Math.min(Math.max(cursor - leading, 0), text.length);
  const at = Array.from(text.slice(0, inside)).length;
  return splitSentence(editLine(side, index, draft), index, at);
}

export function markChapter(
  side: SideState,
  index: number,
  title: string,
): SideState {
  assertIndex(side, index);
  const name = title.trim() === "" ? side.sentences[index] : title.trim();
  const existing = side.chapter_starts.find((s) => s.sentence_index === index);
  if (existing?.title === name) return side;
  const others = side.chapter_starts.filter((s) => s.sentence_index !== index);
  return withStep(
    side,
    { type: "mark_chapter", index, title: name },
    {
      chapter_starts: sortedStarts([
        ...others,
        { ...existing, sentence_index: index, title: name },
      ]),
    },
  );
}

export function titleToChapter(
  side: SideState,
  indices: readonly number[],
  title: string,
): SideState {
  const doomed = [...new Set(indices)].sort((a, b) => a - b);
  if (doomed.length === 0) throw new RangeError("Select the lines to use as the title");
  if (doomed.some((index, i) => i > 0 && index !== doomed[i - 1] + 1)) {
    throw new RangeError("Select lines that follow each other");
  }
  for (const index of doomed) assertIndex(side, index);
  if (doomed[doomed.length - 1] + 1 >= side.sentences.length) {
    throw new RangeError("There is no line after the title to start the chapter");
  }
  const lines = doomed.map((i) => side.sentences[i]);
  const lineMarks = doomed.map((i) => titleMarks(marksAt(side, i)));
  const formatted = lineMarks.some((marks) => marks.length > 0);
  const name = title.trim() || lines.join(" ");
  const drop = new Set(doomed);
  const kept = side.sentences.flatMap((_, i) => (drop.has(i) ? [] : [i]));
  const others = remapToKept(side.chapter_starts, kept).filter(
    (s) => s.sentence_index !== doomed[0],
  );
  return withStep(
    side,
    { type: "title_chapter", indices: doomed, title: name },
    {
      sentences: kept.map((i) => side.sentences[i]),
      ...changedMarks(side, (marks) => kept.map((i) => marks[i])),
      chapter_starts: sortedStarts([
        ...others,
        {
          sentence_index: doomed[0],
          title: name,
          lines,
          ...(formatted ? { line_marks: lineMarks } : {}),
        },
      ]),
      deleted: side.deleted.map((line) => shiftedDeleted(line, doomed)),
    },
  );
}

export function unmarkChapter(side: SideState, index: number): SideState {
  assertIndex(side, index);
  const start = side.chapter_starts.find((s) => s.sentence_index === index);
  if (start === undefined) return side;
  const lines = start.lines ?? [];
  if (lines.length === 0) {
    return withStep(
      side,
      { type: "unmark_chapter", index },
      { chapter_starts: side.chapter_starts.filter((s) => s !== start) },
    );
  }
  return withStep(
    side,
    { type: "unmark_chapter", index, restored: lines.length },
    {
      sentences: side.sentences.toSpliced(index, 0, ...lines),
      ...changedMarks(side, (marks) =>
        marks.toSpliced(
          index,
          0,
          ...lines.map((_, i): Mark[] => [
            ["p", 0, 0, null],
            ...(start.line_marks?.[i] ?? []),
          ]),
        ),
      ),
      chapter_starts: side.chapter_starts
        .filter((s) => s !== start)
        .map((s) =>
          s.sentence_index > index
            ? { ...s, sentence_index: s.sentence_index + lines.length }
            : s,
        ),
      deleted: side.deleted.map((line) =>
        line.position > index ? { ...line, position: line.position + lines.length } : line,
      ),
    },
  );
}

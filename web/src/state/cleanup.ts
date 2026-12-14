import type { ChapterStart, CleanupStep, SideState } from "./project";

function lowerBound(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] < value) low = mid + 1;
    else high = mid;
  }
  return low;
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
  sentences: string[],
  chapterStarts: ChapterStart[],
  step: CleanupStep,
): SideState {
  return {
    sentences,
    chapter_starts: chapterStarts,
    cleanup: [...side.cleanup, step],
  };
}

function sortedStarts(starts: readonly ChapterStart[]): ChapterStart[] {
  return [...starts].sort((a, b) => a.sentence_index - b.sentence_index);
}

function remapToKept(
  starts: readonly ChapterStart[],
  kept: readonly number[],
): ChapterStart[] {
  const titles = new Map<number, string>();
  for (const start of sortedStarts(starts)) {
    const index = lowerBound(kept, start.sentence_index);
    if (index < kept.length) titles.set(index, start.title);
  }
  return [...titles]
    .sort(([a], [b]) => a - b)
    .map(([sentence_index, title]) => ({ sentence_index, title }));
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
    kept.map((i) => side.sentences[i]),
    remapToKept(side.chapter_starts, kept),
    { type: "delete_sentences", indices: doomed },
  );
}

export function skipStart(side: SideState, count: number): SideState {
  assertCount(count);
  if (count === 0) return side;
  return withStep(
    side,
    side.sentences.slice(count),
    sortedStarts(side.chapter_starts)
      .filter((s) => s.sentence_index >= count)
      .map((s) => ({ ...s, sentence_index: s.sentence_index - count })),
    { type: "skip_start", n: count },
  );
}

export function skipEnd(side: SideState, count: number): SideState {
  assertCount(count);
  if (count === 0) return side;
  const stop = Math.max(side.sentences.length - count, 0);
  return withStep(
    side,
    side.sentences.slice(0, stop),
    sortedStarts(side.chapter_starts).filter((s) => s.sentence_index < stop),
    { type: "skip_end", n: count },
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
    side.sentences.with(index, next),
    side.chapter_starts,
    { type: "edit_sentence", index, text: next },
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
  return withStep(side, side.sentences.toSpliced(index, 2, merged), starts, {
    type: "merge_sentences",
    index,
  });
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
  const starts = side.chapter_starts.map((s) =>
    s.sentence_index > index ? { ...s, sentence_index: s.sentence_index + 1 } : s,
  );
  return withStep(side, side.sentences.toSpliced(index, 1, first, second), starts, {
    type: "split_sentence",
    index,
    at,
  });
}

export function splitEdited(
  side: SideState,
  index: number,
  draft: string,
  cursor: number,
): SideState {
  const leading = draft.length - draft.trimStart().length;
  const text = draft.trim();
  const inside = Math.min(Math.max(cursor - leading, 0), text.length);
  const at = Array.from(text.slice(0, inside)).length;
  return splitSentence(editSentence(side, index, text), index, at);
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
    side.sentences,
    sortedStarts([...others, { sentence_index: index, title: name }]),
    { type: "mark_chapter", index, title: name },
  );
}

export function unmarkChapter(side: SideState, index: number): SideState {
  assertIndex(side, index);
  if (!side.chapter_starts.some((s) => s.sentence_index === index)) return side;
  return withStep(
    side,
    side.sentences,
    side.chapter_starts.filter((s) => s.sentence_index !== index),
    { type: "unmark_chapter", index },
  );
}

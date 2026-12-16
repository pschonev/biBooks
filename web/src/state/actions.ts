import type { SideState } from "./project";

export interface Availability {
  deleteLines: boolean;
  deleteBefore: boolean;
  deleteAfter: boolean;
  edit: boolean;
  merge: boolean;
  chapter: boolean;
  startHere: boolean;
  unmark: boolean;
}

export function singleIndex(selected: readonly number[]): number | null {
  return selected.length === 1 ? selected[0] : null;
}

export function isChapterStart(side: SideState, index: number): boolean {
  return side.chapter_starts.some((s) => s.sentence_index === index);
}

export function chapterTitleAt(side: SideState, index: number): string | null {
  const start = side.chapter_starts.find((s) => s.sentence_index === index);
  return start?.title ?? null;
}

function canBeChapterTitle(side: SideState, selected: readonly number[]): boolean {
  if (selected.length === 0) return false;
  const first = selected[0];
  const last = selected[selected.length - 1];
  const contiguous = last - first + 1 === selected.length;
  return contiguous && last + 1 < side.sentences.length;
}

export function availability(
  side: SideState,
  selected: readonly number[],
): Availability {
  const index = singleIndex(selected);
  const last = side.sentences.length - 1;
  return {
    deleteLines: selected.length > 0,
    deleteBefore: index !== null && index > 0,
    deleteAfter: index !== null && index < last,
    edit: index !== null,
    merge: index !== null && index < last,
    chapter: canBeChapterTitle(side, selected),
    startHere: index !== null && !isChapterStart(side, index),
    unmark: index !== null && isChapterStart(side, index),
  };
}

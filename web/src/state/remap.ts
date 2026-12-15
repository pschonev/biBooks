import type { PairSide } from "./alignment";
import { lowerBound, range } from "./cleanup";
import type { CleanupStep, ProjectPair, SideState } from "./project";

const KEEPS_ALIGNMENT: ReadonlySet<CleanupStep["type"]> = new Set<CleanupStep["type"]>([
  "delete_sentences",
  "restore_sentences",
  "skip_start",
  "skip_end",
  "edit_sentence",
  "mark_chapter",
  "unmark_chapter",
  "title_chapter",
]);

function newSteps(before: SideState, after: SideState): CleanupStep[] | null {
  const known = before.cleanup;
  if (after.cleanup.length < known.length) return null;
  if (known.some((step, i) => after.cleanup[i] !== step)) return null;
  return after.cleanup.slice(known.length);
}

function countAfter(step: CleanupStep, count: number): number {
  switch (step.type) {
    case "delete_sentences":
    case "title_chapter":
      return count - step.indices.length;
    case "skip_start":
    case "skip_end":
      return Math.max(count - step.n, 0);
    case "restore_sentences":
      return count + step.indices.length;
    case "unmark_chapter":
      return count + (step.restored ?? 0);
    default:
      return count;
  }
}

function invert(step: CleanupStep, count: number): CleanupStep | null {
  switch (step.type) {
    case "delete_sentences":
    case "title_chapter":
      return { type: "restore_sentences", indices: step.indices };
    case "skip_start":
      return { type: "restore_sentences", indices: range(0, Math.min(step.n, count)) };
    case "skip_end":
      return {
        type: "restore_sentences",
        indices: range(Math.max(count - step.n, 0), count),
      };
    case "restore_sentences":
      return { type: "delete_sentences", indices: step.indices };
    case "unmark_chapter":
      return step.restored
        ? { type: "delete_sentences", indices: range(step.index, step.index + step.restored) }
        : step;
    case "edit_sentence":
    case "mark_chapter":
      return step;
    default:
      return null;
  }
}

function inverted(undone: readonly CleanupStep[], count: number): CleanupStep[] | null {
  const inverses: CleanupStep[] = [];
  let current = count;
  for (const step of undone) {
    const inverse = invert(step, current);
    if (inverse === null) return null;
    inverses.unshift(inverse);
    current = countAfter(step, current);
  }
  return inverses;
}

function stepsBetween(before: SideState, after: SideState): CleanupStep[] | null {
  const forward = newSteps(before, after);
  if (forward !== null) return forward;
  const undone = newSteps(after, before);
  return undone === null ? null : inverted(undone, after.sentences.length);
}

export function canKeepAlignment(before: SideState, after: SideState): boolean {
  const steps = stepsBetween(before, after);
  return steps !== null && steps.every((step) => KEEPS_ALIGNMENT.has(step.type));
}

export function removeSentences(
  pairs: readonly ProjectPair[],
  side: PairSide,
  removed: readonly number[],
): ProjectPair[] {
  const gone = new Set(removed);
  const sorted = [...gone].sort((a, b) => a - b);
  return pairs.flatMap((pair) => {
    const kept = pair[side]
      .filter((index) => !gone.has(index))
      .map((index) => index - lowerBound(sorted, index));
    const next: ProjectPair = {
      ...pair,
      source: side === "source" ? kept : pair.source,
      target: side === "target" ? kept : pair.target,
    };
    if (next.source.length === 0 && next.target.length === 0) return [];
    if (kept.length === pair[side].length) return [next];
    return [{ ...next, score: null, manual: true, approved: false }];
  });
}

function withIndices(
  pair: ProjectPair,
  side: PairSide,
  indices: number[],
): ProjectPair {
  return {
    ...pair,
    source: side === "source" ? indices : pair.source,
    target: side === "target" ? indices : pair.target,
  };
}

function insertSentence(
  pairs: readonly ProjectPair[],
  side: PairSide,
  index: number,
): ProjectPair[] {
  const shifted = pairs.map((pair) =>
    withIndices(
      pair,
      side,
      pair[side].map((i) => (i >= index ? i + 1 : i)),
    ),
  );
  const before = index === 0 ? -1 : shifted.findIndex((p) => p[side].includes(index - 1));
  if (before !== -1 && shifted[before][side].includes(index + 1)) {
    return shifted.map((pair, i) =>
      i === before
        ? {
            ...withIndices(pair, side, [...pair[side], index].sort((a, b) => a - b)),
            score: null,
            manual: true,
            approved: false,
          }
        : pair,
    );
  }
  const created: ProjectPair = {
    source: side === "source" ? [index] : [],
    target: side === "target" ? [index] : [],
    score: null,
    manual: true,
    approved: false,
  };
  return shifted.toSpliced(before + 1, 0, created);
}

export function insertSentences(
  pairs: readonly ProjectPair[],
  side: PairSide,
  positions: readonly number[],
): ProjectPair[] {
  const ascending = [...new Set(positions)].sort((a, b) => a - b);
  return ascending.reduce<ProjectPair[]>(
    (current, index) => insertSentence(current, side, index),
    [...pairs],
  );
}

function markEdited(
  pairs: readonly ProjectPair[],
  side: PairSide,
  index: number,
): ProjectPair[] {
  return pairs.map((pair) =>
    pair[side].includes(index)
      ? { ...pair, score: null, manual: true, approved: false }
      : pair,
  );
}

interface Mapped {
  pairs: ProjectPair[];
  count: number;
}

function applyStep(mapped: Mapped, side: PairSide, step: CleanupStep): Mapped {
  const { pairs, count } = mapped;
  const remove = (removed: number[]): Mapped => ({
    pairs: removeSentences(pairs, side, removed),
    count: count - removed.length,
  });
  switch (step.type) {
    case "delete_sentences":
    case "title_chapter":
      return remove(step.indices);
    case "unmark_chapter": {
      const restored = step.restored ?? 0;
      return {
        pairs: insertSentences(pairs, side, range(step.index, step.index + restored)),
        count: count + restored,
      };
    }
    case "skip_start":
      return remove(range(0, Math.min(step.n, count)));
    case "skip_end":
      return remove(range(Math.max(count - step.n, 0), count));
    case "restore_sentences":
      return {
        pairs: insertSentences(pairs, side, step.indices),
        count: count + step.indices.length,
      };
    case "edit_sentence":
      return { pairs: markEdited(pairs, side, step.index), count };
    default:
      return mapped;
  }
}

export function alignmentAfter(
  pairs: readonly ProjectPair[],
  side: PairSide,
  before: SideState,
  after: SideState,
): ProjectPair[] | null {
  const steps = stepsBetween(before, after);
  if (steps === null || !steps.every((step) => KEEPS_ALIGNMENT.has(step.type))) {
    return null;
  }
  const start: Mapped = { pairs: [...pairs], count: before.sentences.length };
  return steps.reduce((mapped, step) => applyStep(mapped, side, step), start).pairs;
}

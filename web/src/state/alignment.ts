import type { Pair } from "../engine/protocol";
import { joinMarks } from "./marks";
import type { Mark, ProjectPair } from "./project";

export type PairSide = "source" | "target";

const SENTENCE_SEPARATOR = " ";
const MANUAL_SCORE = 1;

export function joinSentences(
  sentences: readonly string[],
  indices: readonly number[],
): string {
  return indices.map((i) => sentences[i]).join(SENTENCE_SEPARATOR);
}

export function pairsFromEngine(pairs: readonly Pair[]): ProjectPair[] {
  return pairs.map((p) => ({
    source: [...p.source_indices],
    target: [...p.target_indices],
    score: p.score,
    manual: false,
    approved: false,
  }));
}

export function toEnginePairs(
  pairs: readonly ProjectPair[],
  source: readonly string[],
  target: readonly string[],
  sourceMarks?: readonly Mark[][],
  targetMarks?: readonly Mark[][],
): Pair[] {
  return pairs.map((p) => ({
    source_indices: p.source,
    target_indices: p.target,
    source_text: joinSentences(source, p.source),
    target_text: joinSentences(target, p.target),
    score: p.score ?? MANUAL_SCORE,
    source_display: null,
    source_marks: joinMarks(source, sourceMarks, p.source),
    target_marks: joinMarks(target, targetMarks, p.target),
  }));
}

function checkSide(
  name: string,
  groups: readonly (readonly number[])[],
  count: number,
): string | null {
  let expected = 0;
  for (const [number, indices] of groups.entries()) {
    const where = `alignment pair ${number}`;
    for (const index of indices) {
      if (!Number.isInteger(index) || index < 0 || index >= count) {
        return `${where}: ${name} index ${index} is outside 0..${count - 1}`;
      }
    }
    for (let i = 1; i < indices.length; i += 1) {
      if (indices[i] !== indices[i - 1] + 1) {
        return `${where}: ${name} indices are not consecutive and increasing`;
      }
    }
    if (indices.length === 0) continue;
    if (indices[0] < expected) {
      return `${where}: ${name} index ${indices[0]} is a duplicate or out of order`;
    }
    if (indices[0] > expected) {
      return `${where}: ${name} indices ${expected}..${indices[0] - 1} are missing or out of order`;
    }
    expected = indices[indices.length - 1] + 1;
  }
  return expected < count
    ? `${name} indices ${expected}..${count - 1} are not in any pair`
    : null;
}

export function validateAlignment(
  pairs: readonly ProjectPair[],
  sourceCount: number,
  targetCount: number,
): string | null {
  for (const [number, pair] of pairs.entries()) {
    if (pair.source.length === 0 && pair.target.length === 0) {
      return `alignment pair ${number} has no source and no target sentences`;
    }
  }
  return (
    checkSide("source", pairs.map((p) => p.source), sourceCount) ??
    checkSide("target", pairs.map((p) => p.target), targetCount)
  );
}

export function assertValidAlignment(
  pairs: readonly ProjectPair[],
  sourceCount: number,
  targetCount: number,
): void {
  const problem = validateAlignment(pairs, sourceCount, targetCount);
  if (problem !== null) throw new Error(problem);
}

export type EditKind = "previous" | "next" | "join" | "split" | "separate" | "approve";

export function clampSelection(selection: number | null, count: number): number | null {
  if (selection === null || count === 0) return null;
  return Math.min(Math.max(selection, 0), count - 1);
}

export function selectionAfter(
  kind: EditKind,
  index: number,
  countBefore: number,
  countAfter: number,
): number | null {
  const actedPairWasRemoved = kind === "previous" && countAfter < countBefore;
  return clampSelection(actedPairWasRemoved ? index - 1 : index, countAfter);
}

function assertPair(pairs: readonly ProjectPair[], index: number): ProjectPair {
  const pair = pairs[index];
  if (pair === undefined) throw new RangeError(`Pair ${index + 1} does not exist`);
  return pair;
}

function withSide(pair: ProjectPair, side: PairSide, indices: number[]): ProjectPair {
  return {
    source: side === "source" ? indices : pair.source,
    target: side === "target" ? indices : pair.target,
    score: null,
    manual: true,
    approved: false,
  };
}

function touched(source: number[], target: number[]): ProjectPair {
  return { source, target, score: null, manual: true, approved: false };
}

export function setApproved(
  pairs: readonly ProjectPair[],
  index: number,
  approved: boolean,
): ProjectPair[] {
  return pairs.with(index, { ...assertPair(pairs, index), approved });
}

function dropEmpty(pairs: ProjectPair[]): ProjectPair[] {
  return pairs.filter((p) => p.source.length > 0 || p.target.length > 0);
}

export function moveToPrevious(
  pairs: readonly ProjectPair[],
  index: number,
  side: PairSide,
): ProjectPair[] {
  const current = assertPair(pairs, index);
  if (index === 0) throw new RangeError("There is no previous pair");
  const previous = assertPair(pairs, index - 1);
  const [moved, ...rest] = current[side];
  if (moved === undefined) throw new RangeError("This side has no sentence to move");
  const next = [...pairs];
  next[index - 1] = withSide(previous, side, [...previous[side], moved]);
  next[index] = withSide(current, side, rest);
  return dropEmpty(next);
}

export function moveToNext(
  pairs: readonly ProjectPair[],
  index: number,
  side: PairSide,
): ProjectPair[] {
  const current = assertPair(pairs, index);
  if (index === pairs.length - 1) throw new RangeError("There is no next pair");
  const following = assertPair(pairs, index + 1);
  const moved = current[side].at(-1);
  if (moved === undefined) throw new RangeError("This side has no sentence to move");
  const next = [...pairs];
  next[index] = withSide(current, side, current[side].slice(0, -1));
  next[index + 1] = withSide(following, side, [moved, ...following[side]]);
  return dropEmpty(next);
}

export function mergeWithNext(
  pairs: readonly ProjectPair[],
  index: number,
): ProjectPair[] {
  const current = assertPair(pairs, index);
  if (index === pairs.length - 1) throw new RangeError("There is no next pair");
  const following = assertPair(pairs, index + 1);
  return pairs.toSpliced(
    index,
    2,
    touched(
      [...current.source, ...following.source],
      [...current.target, ...following.target],
    ),
  );
}

export function isValidSplit(
  pair: ProjectPair,
  sourceCut: number,
  targetCut: number,
): boolean {
  const inRange = (cut: number, length: number) =>
    Number.isInteger(cut) && cut >= 0 && cut <= length;
  if (!inRange(sourceCut, pair.source.length)) return false;
  if (!inRange(targetCut, pair.target.length)) return false;
  const firstHasText = sourceCut > 0 || targetCut > 0;
  const secondHasText = sourceCut < pair.source.length || targetCut < pair.target.length;
  return firstHasText && secondHasText;
}

export function defaultSplit(pair: ProjectPair): [source: number, target: number] {
  const s = pair.source.length;
  const t = pair.target.length;
  const candidates: [number, number][] = [
    [Math.ceil(s / 2), Math.ceil(t / 2)],
    [s, 0],
    [0, t],
    [Math.floor(s / 2), Math.floor(t / 2)],
  ];
  return candidates.find(([a, b]) => isValidSplit(pair, a, b)) ?? [s, 0];
}

export function splitPair(
  pairs: readonly ProjectPair[],
  index: number,
  sourceCut: number,
  targetCut: number,
): ProjectPair[] {
  const pair = assertPair(pairs, index);
  if (!isValidSplit(pair, sourceCut, targetCut)) {
    throw new RangeError("Choose a place that leaves something on both sides of the cut");
  }
  return pairs.toSpliced(
    index,
    1,
    touched(pair.source.slice(0, sourceCut), pair.target.slice(0, targetCut)),
    touched(pair.source.slice(sourceCut), pair.target.slice(targetCut)),
  );
}

export function detachSide(
  pairs: readonly ProjectPair[],
  index: number,
  side: PairSide,
): ProjectPair[] {
  const pair = assertPair(pairs, index);
  if (pair.source.length === 0 || pair.target.length === 0) {
    throw new RangeError("This pair is already unmatched");
  }
  const detached =
    side === "source" ? touched(pair.source, []) : touched([], pair.target);
  const rest = side === "source" ? touched([], pair.target) : touched(pair.source, []);
  return pairs.toSpliced(index, 1, detached, rest);
}

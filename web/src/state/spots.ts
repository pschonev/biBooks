import type { ProjectPair } from "./project";
import { isUnmatched } from "./quality";

export const WEAKEST_SPOT_COUNT = 20;

export type SpotKind = "unmatched" | "uncertain";

export interface Spot {
  kind: SpotKind;
  first: number;
  last: number;
}

export function unmatchedRuns(pairs: readonly ProjectPair[]): Spot[] {
  const runs: Spot[] = [];
  let start: number | null = null;
  for (const [i, pair] of pairs.entries()) {
    if (isUnmatched(pair) && !pair.approved) {
      start ??= i;
    } else if (start !== null) {
      runs.push({ kind: "unmatched", first: start, last: i - 1 });
      start = null;
    }
  }
  if (start !== null) {
    runs.push({ kind: "unmatched", first: start, last: pairs.length - 1 });
  }
  return runs;
}

export function weakestMatches(
  pairs: readonly ProjectPair[],
  count: number = WEAKEST_SPOT_COUNT,
): Spot[] {
  return pairs
    .flatMap((pair, i) =>
      isUnmatched(pair) || pair.score === null ? [] : [{ i, score: pair.score }],
    )
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, count)
    .filter(({ i }) => !pairs[i].approved)
    .map(({ i }) => ({ kind: "uncertain" as const, first: i, last: i }));
}

export function findSpots(pairs: readonly ProjectPair[]): Spot[] {
  return [...unmatchedRuns(pairs), ...weakestMatches(pairs)].sort(
    (a, b) => a.first - b.first,
  );
}

export function spotRows(spots: readonly Spot[]): Set<number> {
  const rows = new Set<number>();
  for (const spot of spots) {
    for (let i = spot.first; i <= spot.last; i += 1) rows.add(i);
  }
  return rows;
}

export function spotIndexAt(spots: readonly Spot[], row: number): number | null {
  const found = spots.findIndex((s) => row >= s.first && row <= s.last);
  return found < 0 ? null : found;
}

export function stepSpot(
  spots: readonly Spot[],
  row: number | null,
  delta: 1 | -1,
): number | null {
  if (spots.length === 0) return null;
  if (delta === 1) {
    const after = spots.findIndex((s) => row === null || s.first > row);
    return after < 0 ? 0 : after;
  }
  const before = spots.findLastIndex((s) => row !== null && s.last < row);
  return before < 0 ? spots.length - 1 : before;
}

export function describeSpot(spot: Spot): string {
  if (spot.kind === "uncertain") return `Pair ${spot.first + 1}: uncertain match`;
  const length = spot.last - spot.first + 1;
  if (length === 1) return `Pair ${spot.first + 1}: no partner`;
  return `Pairs ${spot.first + 1} to ${spot.last + 1}: no partner (${length} in a row)`;
}

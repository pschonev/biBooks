import type { ProjectPair } from "./project";

export const UNMATCHED_WARN_SHARE = 0.15;
export const UNMATCHED_RUN_WARN = 25;
export const GOOD_UNMATCHED_SHARE = 0.02;

const P90_FRACTION = 0.9;
const PERCENT = 100;
const TINY_SHARE = 0.001;
const DECIMAL_SHARE = 0.1;

export type Verdict = "good" | "check" | "problem";
export type Certainty = "high" | "medium" | "low" | "none" | "edited" | "approved";

export interface QualityReport {
  pairCount: number;
  unmatchedCount: number;
  unmatchedSentences: number;
  totalSentences: number;
  unmatchedShare: number;
  medianScore: number;
  p90Score: number;
  longestUnmatchedRun: readonly [length: number, start: number];
  warnings: string[];
}

export function isUnmatched(pair: ProjectPair): boolean {
  return pair.source.length === 0 || pair.target.length === 0;
}

export function longestRun(
  pairs: readonly ProjectPair[],
): readonly [length: number, start: number] {
  let bestLength = 0;
  let bestStart = 0;
  let length = 0;
  for (const [i, pair] of pairs.entries()) {
    length = isUnmatched(pair) ? length + 1 : 0;
    if (length > bestLength) {
      bestLength = length;
      bestStart = i - length + 1;
    }
  }
  return [bestLength, bestStart];
}

export function percentile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil(fraction * sorted.length);
  return sorted[Math.max(rank - 1, 0)];
}

export function median(sorted: readonly number[]): number {
  if (sorted.length === 0) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function matchedScores(pairs: readonly ProjectPair[]): number[] {
  return pairs
    .flatMap((p) => (isUnmatched(p) || p.score === null ? [] : [p.score]))
    .sort((a, b) => a - b);
}

export function percentText(share: number): string {
  if (share <= 0) return "0%";
  if (share < TINY_SHARE) return "<0.1%";
  const percent = share * PERCENT;
  if (share >= DECIMAL_SHARE) return `${Math.round(percent)}%`;
  return `${percent.toFixed(1).replace(/\.0$/, "")}%`;
}

function sentenceCount(pairs: readonly ProjectPair[]): number {
  return pairs.reduce((sum, p) => sum + p.source.length + p.target.length, 0);
}

export function summarize(pairs: readonly ProjectPair[]): QualityReport {
  const unmatchedCount = pairs.filter(isUnmatched).length;
  const scores = matchedScores(pairs);
  const share = pairs.length === 0 ? 0 : unmatchedCount / pairs.length;
  const run = longestRun(pairs);
  const warnings: string[] = [];
  if (share >= UNMATCHED_WARN_SHARE) {
    warnings.push(
      `${percentText(share)} of the pairs have no counterpart; the texts may be different editions or badly cleaned`,
    );
  }
  if (run[0] >= UNMATCHED_RUN_WARN) {
    warnings.push(
      `${run[0]} consecutive unmatched pairs starting at pair ${run[1]}; check for a missing or extra section`,
    );
  }
  return {
    pairCount: pairs.length,
    unmatchedCount,
    unmatchedSentences: sentenceCount(pairs.filter(isUnmatched)),
    totalSentences: sentenceCount(pairs),
    unmatchedShare: share,
    medianScore: median(scores),
    p90Score: percentile(scores, P90_FRACTION),
    longestUnmatchedRun: run,
    warnings,
  };
}

export function verdictOf(report: QualityReport): Verdict {
  if (report.warnings.length > 0) return "problem";
  return report.unmatchedShare <= GOOD_UNMATCHED_SHARE ? "good" : "check";
}

export function certaintyOf(pair: ProjectPair, report: QualityReport): Certainty {
  if (pair.approved) return "approved";
  if (isUnmatched(pair)) return "none";
  if (pair.score === null) return "edited";
  if (pair.score >= report.p90Score) return "low";
  return pair.score > report.medianScore ? "medium" : "high";
}

export function describeQuality(report: QualityReport): string {
  const matched = report.pairCount - report.unmatchedCount;
  const head = `${matched.toLocaleString()} matched ${matched === 1 ? "pair" : "pairs"}.`;
  const lonely = report.unmatchedSentences;
  if (lonely === 0) return `${head} Every sentence has a partner.`;
  const one = lonely === 1;
  const share = lonely / report.totalSentences;
  return `${head} ${lonely.toLocaleString()} ${one ? "sentence" : "sentences"} (${percentText(share)}) ${one ? "has" : "have"} no partner.`;
}

export function verdictText(verdict: Verdict): string {
  if (verdict === "good") return "Looks good";
  if (verdict === "check") return "Check the highlighted spots";
  return "Something probably went wrong";
}

export function verdictAdvice(verdict: Verdict): string {
  if (verdict === "good") {
    return "The two texts line up well. The spots to check are folded away below if you want to look.";
  }
  if (verdict === "check") {
    return "Most of the book lines up, but a few places need a quick look. Fixing them is optional.";
  }
  return "Many sentences have no partner. Check that both texts are the same book, in the languages you chose, and that the start and end of each text were cleaned up.";
}

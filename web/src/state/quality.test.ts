import { describe, expect, it } from "vitest";
import type { ProjectPair } from "./project";
import {
  UNMATCHED_RUN_WARN,
  UNMATCHED_WARN_SHARE,
  certaintyOf,
  describeQuality,
  percentText,
  summarize,
  verdictOf,
} from "./quality";
import {
  findSpots,
  spotIndexAt,
  stepSpot,
  unmatchedRuns,
  weakestMatches,
} from "./spots";
import { chapterStartMap, pairChapterTitle, relativeTime, safeFileName, visibleRows } from "./view";

function unmatched(): ProjectPair {
  return { source: [0], target: [], score: 0, manual: false, approved: false };
}

function matched(score: number): ProjectPair {
  return { source: [0], target: [0], score, manual: false, approved: false };
}

function approve(pair: ProjectPair): ProjectPair {
  return { ...pair, approved: true };
}

describe("summarize mirrors the Python tests", () => {
  it("handles an empty alignment", () => {
    const report = summarize([]);
    expect(report.pairCount).toBe(0);
    expect(report.unmatchedShare).toBe(0);
    expect(report.medianScore).toBe(0);
    expect(report.p90Score).toBe(0);
    expect(report.longestUnmatchedRun).toEqual([0, 0]);
    expect(report.warnings).toEqual([]);
  });

  it("has no warnings for a healthy alignment", () => {
    const pairs = Array.from({ length: 10 }, (_, i) => matched((i + 1) / 10));
    pairs.splice(3, 0, unmatched());
    const report = summarize(pairs);
    expect(report.pairCount).toBe(11);
    expect(report.unmatchedCount).toBe(1);
    expect(report.medianScore).toBeCloseTo(0.55);
    expect(report.p90Score).toBeCloseTo(0.9);
    expect(report.longestUnmatchedRun).toEqual([1, 3]);
    expect(report.warnings).toEqual([]);
  });

  it("warns on the unmatched share", () => {
    const pairs = [
      ...Array.from({ length: 17 }, () => matched(0.9)),
      ...Array.from({ length: 3 }, unmatched),
    ];
    expect(UNMATCHED_WARN_SHARE).toBe(0.15);
    const report = summarize(pairs);
    expect(report.unmatchedShare).toBeCloseTo(0.15);
    expect(report.warnings).toHaveLength(1);
    expect(report.warnings[0]).toContain("15%");
  });

  it("warns on a long unmatched run only at the limit", () => {
    const pairs = Array.from({ length: 200 }, () => matched(0.9));
    pairs.splice(50, UNMATCHED_RUN_WARN, ...Array.from({ length: UNMATCHED_RUN_WARN }, unmatched));
    const report = summarize(pairs);
    expect(report.longestUnmatchedRun).toEqual([UNMATCHED_RUN_WARN, 50]);
    expect(report.warnings).toHaveLength(1);
    expect(report.warnings[0]).toContain("pair 50");

    const shorter = Array.from({ length: 200 }, () => matched(0.9));
    shorter.splice(
      50,
      UNMATCHED_RUN_WARN - 1,
      ...Array.from({ length: UNMATCHED_RUN_WARN - 1 }, unmatched),
    );
    expect(summarize(shorter).warnings).toEqual([]);
  });

  it("ignores edited pairs without a score", () => {
    const edited: ProjectPair = {
      source: [0],
      target: [0],
      score: null,
      manual: true,
      approved: false,
    };
    expect(summarize([edited, matched(0.4)]).medianScore).toBeCloseTo(0.4);
  });
});

describe("verdict and wording", () => {
  it("grades the alignment", () => {
    const good = summarize([...Array.from({ length: 99 }, () => matched(0.2)), unmatched()]);
    expect(verdictOf(good)).toBe("good");
    const check = summarize([...Array.from({ length: 90 }, () => matched(0.2)), ...Array.from({ length: 10 }, unmatched)]);
    expect(verdictOf(check)).toBe("check");
    const problem = summarize([...Array.from({ length: 8 }, () => matched(0.2)), ...Array.from({ length: 2 }, unmatched)]);
    expect(verdictOf(problem)).toBe("problem");
  });

  it("describes the result in plain words", () => {
    const pairs = [...Array.from({ length: 19 }, () => matched(0.2)), unmatched()];
    expect(describeQuality(summarize(pairs))).toBe(
      "19 matched pairs. 1 sentence (2.6%) has no partner.",
    );
    const wide: ProjectPair = {
      source: [0, 1, 2],
      target: [],
      score: null,
      manual: true,
      approved: false,
    };
    const report = summarize([matched(0.1), wide]);
    expect(report.unmatchedSentences).toBe(3);
    expect(report.totalSentences).toBe(5);
    expect(describeQuality(summarize([matched(0.1)]))).toContain("Every sentence has a partner");
  });

  it("labels certainty from the score", () => {
    const pairs = Array.from({ length: 10 }, (_, i) => matched((i + 1) / 10));
    const report = summarize(pairs);
    expect(certaintyOf(pairs[0], report)).toBe("high");
    expect(certaintyOf(pairs[7], report)).toBe("medium");
    expect(certaintyOf(pairs[9], report)).toBe("low");
    expect(certaintyOf(unmatched(), report)).toBe("none");
    expect(certaintyOf({ ...pairs[0], score: null }, report)).toBe("edited");
    expect(certaintyOf(approve(pairs[9]), report)).toBe("approved");
    expect(certaintyOf(approve(unmatched()), report)).toBe("approved");
  });

  it("keeps the summary numbers when pairs are approved", () => {
    const pairs = [matched(0.1), unmatched(), matched(0.9)];
    const approved = pairs.map(approve);
    expect(summarize(approved)).toEqual(summarize(pairs));
  });

  it("words small shares without rounding them away", () => {
    expect(percentText(0)).toBe("0%");
    expect(percentText(0.0005)).toBe("<0.1%");
    expect(percentText(0.011)).toBe("1.1%");
    expect(percentText(0.04)).toBe("4%");
    expect(percentText(0.5)).toBe("50%");
  });
});

describe("spots to check", () => {
  const pairs = [
    matched(0.1),
    unmatched(),
    unmatched(),
    matched(0.9),
    matched(0.2),
    unmatched(),
  ];

  it("finds runs of unmatched pairs", () => {
    expect(unmatchedRuns(pairs)).toEqual([
      { kind: "unmatched", first: 1, last: 2 },
      { kind: "unmatched", first: 5, last: 5 },
    ]);
  });

  it("finds the weakest matches, worst first", () => {
    expect(weakestMatches(pairs, 2).map((s) => s.first)).toEqual([3, 4]);
  });

  it("orders all spots by position and steps through them in a loop", () => {
    const spots = findSpots(pairs);
    expect(spots.map((s) => s.first)).toEqual([0, 1, 3, 4, 5]);
    expect(spotIndexAt(spots, 2)).toBe(1);
    expect(spotIndexAt(spots, 99)).toBeNull();
    expect(stepSpot(spots, null, 1)).toBe(0);
    expect(stepSpot(spots, null, -1)).toBe(4);
    expect(stepSpot(spots, 0, 1)).toBe(1);
    expect(stepSpot(spots, 2, 1)).toBe(2);
    expect(stepSpot(spots, 5, 1)).toBe(0);
    expect(stepSpot(spots, 3, -1)).toBe(1);
    expect(stepSpot(spots, 0, -1)).toBe(4);
    expect(stepSpot([], null, 1)).toBeNull();
  });

  it("leaves out approved pairs and splits unmatched runs around them", () => {
    const checked = [pairs[0], pairs[1], approve(pairs[2]), pairs[3], approve(pairs[4]), pairs[5]];
    expect(unmatchedRuns(checked)).toEqual([
      { kind: "unmatched", first: 1, last: 1 },
      { kind: "unmatched", first: 5, last: 5 },
    ]);
    expect(weakestMatches(checked, 2).map((s) => s.first)).toEqual([3]);
    expect(findSpots([approve(pairs[3]), approve(pairs[1])]).map((s) => s.first)).toEqual([]);
  });

  it("can list only the rows with spots", () => {
    const spots = unmatchedRuns(pairs);
    expect(visibleRows(pairs, spots, true)).toEqual([1, 2, 5]);
    expect(visibleRows(pairs, spots, false)).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe("view helpers", () => {
  it("finds the chapter title of a pair from its source sentences", () => {
    const starts = chapterStartMap([{ sentence_index: 3, title: "Two" }]);
    expect(
      pairChapterTitle(
        { source: [2, 3], target: [], score: null, manual: true, approved: false },
        starts,
      ),
    ).toBe("Two");
    expect(pairChapterTitle(matched(0.1), starts)).toBeNull();
  });

  it("words relative time and builds safe file names", () => {
    expect(relativeTime(0, 30_000)).toBe("just now");
    expect(relativeTime(0, 5 * 60_000)).toBe("5 minutes ago");
    expect(relativeTime(0, 3 * 3_600_000)).toBe("3 hours ago");
    expect(relativeTime(0, 2 * 86_400_000)).toBe("2 days ago");
    expect(safeFileName('Die Verwandlung: "Ein/Buch"?')).toBe("Die Verwandlung EinBuch");
    expect(safeFileName("???")).toBe("bilingual-book");
  });
});

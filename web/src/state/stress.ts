import type { Pair, Progress } from "../engine/protocol";
import { megabytes } from "./engineView";

export const STRESS_LANGUAGE = "ru";
export const STRESS_BUSY_LABEL = "Adding stress marks…";

export interface BusyView {
  label: string;
  fraction: number | null;
  note: string;
}

export function stressTexts(pairs: readonly Pair[]): string[] {
  return pairs.map((pair) => pair.source_text);
}

export function withStressDisplay(
  pairs: readonly Pair[],
  displays: readonly string[],
): Pair[] {
  if (displays.length !== pairs.length) {
    throw new Error("The stress marks do not match the pairs");
  }
  return pairs.map((pair, i) => ({
    ...pair,
    source_display: pair.source_text === "" ? null : displays[i],
  }));
}

export function stressedPreviewPairs(
  pairs: readonly Pair[],
  displays: ReadonlyMap<string, string>,
  limit: number,
): Pair[] {
  return pairs.map((pair, i) => ({
    ...pair,
    source_display: i < limit ? (displays.get(pair.source_text) ?? null) : null,
  }));
}

export function stressBusyView(progress: Progress): BusyView {
  if (progress.kind === "stressModel") {
    return {
      label: "Downloading the stress marks model",
      fraction: progress.fraction,
      note:
        progress.total > 0
          ? `${megabytes(progress.done)} of ${megabytes(progress.total)} MB`
          : "",
    };
  }
  if (progress.kind === "stress" && progress.total > 0) {
    return {
      label: `Adding stress marks… ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()}`,
      fraction: progress.fraction,
      note: "",
    };
  }
  return { label: STRESS_BUSY_LABEL, fraction: null, note: "" };
}

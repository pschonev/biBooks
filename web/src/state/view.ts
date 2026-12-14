import type { ProjectPair } from "./project";
import { type Spot, spotRows } from "./spots";

export function visibleRows(
  pairs: readonly ProjectPair[],
  spots: readonly Spot[],
  onlySpots: boolean,
): number[] {
  if (!onlySpots) return pairs.map((_, i) => i);
  return [...spotRows(spots)].sort((a, b) => a - b);
}

export function rowPosition(rows: readonly number[], pairIndex: number): number | null {
  let low = 0;
  let high = rows.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (rows[mid] === pairIndex) return mid;
    if (rows[mid] < pairIndex) low = mid + 1;
    else high = mid - 1;
  }
  return null;
}

export function chapterStartMap(
  starts: readonly { sentence_index: number; title: string }[],
): Map<number, string> {
  return new Map(starts.map((s) => [s.sentence_index, s.title]));
}

export function pairChapterTitle(
  pair: ProjectPair,
  starts: ReadonlyMap<number, string>,
): string | null {
  for (const index of pair.source) {
    const title = starts.get(index);
    if (title !== undefined) return title;
  }
  return null;
}

export function relativeTime(then: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export function safeFileName(title: string): string {
  const cleaned = title
    .replace(/[^\p{L}\p{N} _-]+/gu, "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 80)
    .trim();
  return cleaned === "" ? "bilingual-book" : cleaned;
}

export interface SearchResult {
  indices: number[];
  error: string | null;
}

const NO_RESULT: SearchResult = { indices: [], error: null };
const INVALID_PATTERN = "That pattern isn't valid.";

function plainMatcher(query: string): (text: string) => boolean {
  const needle = query.toLowerCase();
  return (text) => text.toLowerCase().includes(needle);
}

function patternMatcher(query: string): ((text: string) => boolean) | null {
  try {
    const pattern = new RegExp(query, "i");
    return (text) => pattern.test(text);
  } catch {
    return null;
  }
}

export type Direction = "next" | "previous";

export function nextMatch(
  indices: readonly number[],
  active: number | null,
  direction: Direction,
): number | null {
  if (indices.length === 0) return null;
  const first = indices[0];
  const last = indices[indices.length - 1];
  if (active === null) return direction === "next" ? first : last;
  if (direction === "next") return indices.find((i) => i > active) ?? first;
  return indices.findLast((i) => i < active) ?? last;
}

export function matchPosition(
  indices: readonly number[],
  active: number | null,
): number | null {
  if (active === null) return null;
  const at = indices.indexOf(active);
  return at === -1 ? null : at + 1;
}

export function findMatches(
  sentences: readonly string[],
  query: string,
  usePattern: boolean,
): SearchResult {
  if (query === "") return NO_RESULT;
  const matches = usePattern ? patternMatcher(query) : plainMatcher(query);
  if (matches === null) return { indices: [], error: INVALID_PATTERN };
  const indices = sentences.flatMap((text, i) => (matches(text) ? [i] : []));
  return { indices, error: null };
}

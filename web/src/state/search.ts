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

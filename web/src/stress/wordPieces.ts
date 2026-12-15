const CONTINUING_PREFIX = "##";
const WHITESPACE = /\s/;
const PUNCTUATION = /\p{P}/u;
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;

export interface TokenSpan {
  start: number;
  end: number;
  isSubword: boolean;
}

export interface Entity {
  entity: string;
  start: number;
  end: number;
}

function isBreak(char: string): boolean {
  return (
    WHITESPACE.test(char) || PUNCTUATION.test(char) || ASCII_PUNCTUATION.test(char)
  );
}

function skipSpaces(text: string, from: number): number {
  let pos = from;
  while (pos < text.length && WHITESPACE.test(text[pos])) pos += 1;
  return pos;
}

function wordEnd(text: string, start: number): number {
  let pos = start + 1;
  if (isBreak(text[start] ?? "")) return pos;
  while (pos < text.length && !isBreak(text[pos])) pos += 1;
  return pos;
}

export function locateTokens(
  text: string,
  tokens: readonly string[],
  unknown: string,
): TokenSpan[] {
  const spans: TokenSpan[] = [];
  let pos = 0;
  for (const token of tokens) {
    const isUnknown = token === unknown;
    const isContinuation = !isUnknown && token.startsWith(CONTINUING_PREFIX);
    const start = isContinuation ? pos : skipSpaces(text, pos);
    const surface = isContinuation ? token.slice(CONTINUING_PREFIX.length) : token;
    const end = isUnknown ? wordEnd(text, start) : start + surface.length;
    spans.push({ start, end, isSubword: isContinuation });
    pos = end;
  }
  return spans;
}

export function softmaxRow(
  logits: ArrayLike<number>,
  offset: number,
  size: number,
): number[] {
  let max = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < size; i += 1) max = Math.max(max, logits[offset + i]);
  const exps = Array.from({ length: size }, (_, i) => Math.exp(logits[offset + i] - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((value) => value / sum);
}

function argmax(values: readonly number[]): number {
  let best = 0;
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] > values[best]) best = i;
  }
  return best;
}

function averageRows(rows: readonly (readonly number[])[]): number[] {
  return rows[0].map((_, label) => {
    const sum = rows.reduce((total, row) => total + row[label], 0);
    return sum / rows.length;
  });
}

export function aggregateWords(
  spans: readonly TokenSpan[],
  scores: readonly (readonly number[])[],
  labels: readonly string[],
): Entity[] {
  const words: Entity[] = [];
  let group: number[] = [];
  const flush = () => {
    if (group.length === 0) return;
    const average = averageRows(group.map((i) => scores[i]));
    words.push({
      entity: labels[argmax(average)],
      start: spans[group[0]].start,
      end: spans[group[group.length - 1]].end,
    });
    group = [];
  };
  spans.forEach((span, i) => {
    if (!span.isSubword) flush();
    group.push(i);
  });
  flush();
  return words;
}

export function labelAt(
  entities: readonly Entity[],
  position: number,
  fallback: string,
): string {
  let low = 0;
  let high = entities.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (entities[mid].start <= position) low = mid + 1;
    else high = mid;
  }
  const found = entities[low - 1];
  return found !== undefined && position < found.end ? found.entity : fallback;
}

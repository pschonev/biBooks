import type { Mark, SideState } from "./project";

export function textLength(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

export function shiftMarks(marks: readonly Mark[], by: number): Mark[] {
  return marks.map(([kind, start, end, note]) => [kind, start + by, end + by, note]);
}

export function hasMarks(side: SideState): boolean {
  return side.marks !== undefined && side.marks.length > 0;
}

export function marksAt(side: SideState, index: number): Mark[] {
  return side.marks?.[index] ?? [];
}

export function joinMarks(
  sentences: readonly string[],
  marks: readonly Mark[][] | undefined,
  indices: readonly number[],
): Mark[] {
  if (marks === undefined || marks.length === 0) return [];
  const joined: Mark[] = [];
  let offset = 0;
  for (const i of indices) {
    joined.push(...(offset === 0 ? marks[i] : shiftMarks(marks[i], offset)));
    offset += textLength(sentences[i]) + 1;
  }
  return joined;
}

/** Follow an edit by keeping marks in place around the part of the text that changed. */
export function editMarks(marks: readonly Mark[], before: string, after: string): Mark[] {
  const old = Array.from(before);
  const next = Array.from(after);
  const shortest = Math.min(old.length, next.length);
  let prefix = 0;
  while (prefix < shortest && old[prefix] === next[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < shortest - prefix && old.at(-1 - suffix) === next.at(-1 - suffix)) {
    suffix += 1;
  }
  const move = (position: number, inside: number): number => {
    if (position <= prefix) return position;
    if (position >= old.length - suffix) return position + next.length - old.length;
    return inside;
  };
  const inserted = prefix + suffix === old.length;
  return marks.flatMap(([kind, start, end, note]): Mark[] => {
    const stop = move(end, next.length - suffix);
    if (start === end) return [[kind, stop, stop, note]];
    const pushed = inserted && start === prefix && kind !== "h";
    const first = pushed ? start + next.length - old.length : move(start, prefix);
    return first < stop ? [[kind, first, stop, note]] : [];
  });
}

/** Divide marks over text[0:firstEnd] and text[secondStart:]. */
export function splitMarks(
  marks: readonly Mark[],
  firstStart: number,
  firstEnd: number,
  secondStart: number,
): [Mark[], Mark[]] {
  const first: Mark[] = [];
  const second: Mark[] = [];
  for (const [kind, start, end, note] of marks) {
    if (start === end) {
      const side = start <= firstEnd ? first : second;
      const origin = start <= firstEnd ? firstStart : secondStart;
      const at = Math.max(start - origin, 0);
      const atEdge = kind === "br" && start >= firstEnd && start <= secondStart;
      if (!atEdge) side.push([kind, at, at, note]);
      continue;
    }
    const from = Math.max(start, firstStart);
    const to = Math.min(end, firstEnd);
    if (from < to) first.push([kind, from - firstStart, to - firstStart, note]);
    if (end > secondStart) {
      second.push([kind, Math.max(start - secondStart, 0), end - secondStart, note]);
    }
  }
  return [first, second];
}

/** Marks for a chapter title line, where paragraph and heading marks have no meaning. */
export function titleMarks(marks: readonly Mark[]): Mark[] {
  return marks.filter(([kind]) => kind !== "p" && kind !== "h");
}

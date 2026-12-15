import type { DeletedLine } from "./project";

export const COLLAPSE_FROM = 4;

export type DisplayRow =
  | { kind: "line"; index: number }
  | { kind: "deleted"; deletedIndex: number }
  | { kind: "run"; position: number; first: number; count: number; open: boolean };

function pushRun(
  rows: DisplayRow[],
  position: number,
  first: number,
  stop: number,
  expanded: ReadonlySet<number>,
): void {
  const count = stop - first;
  if (count === 0) return;
  const open = expanded.has(position);
  if (count >= COLLAPSE_FROM) rows.push({ kind: "run", position, first, count, open });
  if (count < COLLAPSE_FROM || open) {
    for (let deletedIndex = first; deletedIndex < stop; deletedIndex++) {
      rows.push({ kind: "deleted", deletedIndex });
    }
  }
}

export function buildDisplayRows(
  keptCount: number,
  deleted: readonly DeletedLine[],
  expanded: ReadonlySet<number>,
): DisplayRow[] {
  const rows: DisplayRow[] = [];
  let next = 0;
  for (let position = 0; position <= keptCount; position++) {
    const first = next;
    while (next < deleted.length && deleted[next].position === position) next++;
    pushRun(rows, position, first, next, expanded);
    if (position < keptCount) rows.push({ kind: "line", index: position });
  }
  return rows;
}

export function rowOfLine(rows: readonly DisplayRow[], index: number): number {
  return rows.findIndex((row) => row.kind === "line" && row.index === index);
}

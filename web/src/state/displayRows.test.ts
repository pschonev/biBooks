import { describe, expect, it } from "vitest";
import { buildDisplayRows, rowOfLine } from "./displayRows";
import type { DeletedLine } from "./project";

function gone(position: number, count: number): DeletedLine[] {
  return Array.from({ length: count }, (_, i) => ({ position, text: `d${position}-${i}` }));
}

const NONE = new Set<number>();

describe("buildDisplayRows", () => {
  it("lists kept lines by their index when nothing is deleted", () => {
    expect(buildDisplayRows(3, [], NONE)).toEqual([
      { kind: "line", index: 0 },
      { kind: "line", index: 1 },
      { kind: "line", index: 2 },
    ]);
  });

  it("keeps up to three deleted lines in place, in reading order", () => {
    const rows = buildDisplayRows(2, [...gone(1, 3)], NONE);
    expect(rows).toEqual([
      { kind: "line", index: 0 },
      { kind: "deleted", deletedIndex: 0 },
      { kind: "deleted", deletedIndex: 1 },
      { kind: "deleted", deletedIndex: 2 },
      { kind: "line", index: 1 },
    ]);
  });

  it("collapses four or more deleted lines at one position into a run", () => {
    const rows = buildDisplayRows(1, [...gone(0, 1), ...gone(1, 4)], NONE);
    expect(rows).toEqual([
      { kind: "deleted", deletedIndex: 0 },
      { kind: "line", index: 0 },
      { kind: "run", position: 1, first: 1, count: 4, open: false },
    ]);
  });

  it("shows the lines of an expanded run after its header", () => {
    const rows = buildDisplayRows(0, gone(0, 4), new Set([0]));
    expect(rows).toEqual([
      { kind: "run", position: 0, first: 0, count: 4, open: true },
      { kind: "deleted", deletedIndex: 0 },
      { kind: "deleted", deletedIndex: 1 },
      { kind: "deleted", deletedIndex: 2 },
      { kind: "deleted", deletedIndex: 3 },
    ]);
  });

  it("numbers only kept lines and finds their row", () => {
    const rows = buildDisplayRows(3, [...gone(0, 5), ...gone(2, 1)], NONE);
    const lines = rows.flatMap((row) => (row.kind === "line" ? [row.index] : []));
    expect(lines).toEqual([0, 1, 2]);
    expect(rowOfLine(rows, 0)).toBe(1);
    expect(rowOfLine(rows, 2)).toBe(4);
    expect(rowOfLine(rows, 3)).toBe(-1);
  });
});

import { describe, expect, it } from "vitest";
import { findMatches } from "./search";
import {
  NO_SELECTION,
  clickSelection,
  moveActive,
  selectAll,
  sortedSelection,
} from "./selection";

const PLAIN = { shift: false, toggle: false };

describe("selection", () => {
  it("selects a single line on click", () => {
    const one = clickSelection(NO_SELECTION, 4, PLAIN);
    expect(sortedSelection(one)).toEqual([4]);
  });

  it("selects a range with shift from the anchor", () => {
    const anchor = clickSelection(NO_SELECTION, 2, PLAIN);
    const range = clickSelection(anchor, 5, { shift: true, toggle: false });
    expect(sortedSelection(range)).toEqual([2, 3, 4, 5]);
    const back = clickSelection(range, 0, { shift: true, toggle: false });
    expect(sortedSelection(back)).toEqual([0, 1, 2]);
  });

  it("toggles single lines with ctrl or cmd", () => {
    let selection = clickSelection(NO_SELECTION, 1, PLAIN);
    selection = clickSelection(selection, 4, { shift: false, toggle: true });
    expect(sortedSelection(selection)).toEqual([1, 4]);
    selection = clickSelection(selection, 1, { shift: false, toggle: true });
    expect(sortedSelection(selection)).toEqual([4]);
  });

  it("moves with the arrow keys within bounds and extends with shift", () => {
    let selection = moveActive(NO_SELECTION, 1, 3, false);
    expect(sortedSelection(selection)).toEqual([0]);
    selection = moveActive(selection, 5, 3, true);
    expect(sortedSelection(selection)).toEqual([0, 1, 2]);
    selection = moveActive(selection, 1, 3, false);
    expect(sortedSelection(selection)).toEqual([2]);
  });

  it("selects everything", () => {
    expect(sortedSelection(selectAll(3))).toEqual([0, 1, 2]);
  });
});

describe("findMatches", () => {
  const lines = ["Page 1", "Hello", "page 22", "Chapter (1)"];

  it("searches plain text without caring about case", () => {
    expect(findMatches(lines, "page", false).indices).toEqual([0, 2]);
    expect(findMatches(lines, "(1)", false).indices).toEqual([3]);
  });

  it("supports patterns and reports invalid ones", () => {
    expect(findMatches(lines, "^page \\d+$", true).indices).toEqual([0, 2]);
    const broken = findMatches(lines, "(", true);
    expect(broken.indices).toEqual([]);
    expect(broken.error).not.toBeNull();
  });

  it("finds nothing for an empty query", () => {
    expect(findMatches(lines, "", false).indices).toEqual([]);
  });
});

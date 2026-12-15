import { describe, expect, it } from "vitest";
import { findMatches, matchPosition, nextMatch } from "./search";

const MATCHES = [2, 5, 9];

describe("nextMatch", () => {
  it("moves to the next match after the active line", () => {
    expect(nextMatch(MATCHES, 2, "next")).toBe(5);
    expect(nextMatch(MATCHES, 5, "next")).toBe(9);
  });

  it("wraps around forwards", () => {
    expect(nextMatch(MATCHES, 9, "next")).toBe(2);
    expect(nextMatch(MATCHES, 12, "next")).toBe(2);
  });

  it("moves to the previous match and wraps backwards", () => {
    expect(nextMatch(MATCHES, 9, "previous")).toBe(5);
    expect(nextMatch(MATCHES, 2, "previous")).toBe(9);
    expect(nextMatch(MATCHES, 0, "previous")).toBe(9);
  });

  it("starts at the first or last match without an active line", () => {
    expect(nextMatch(MATCHES, null, "next")).toBe(2);
    expect(nextMatch(MATCHES, null, "previous")).toBe(9);
  });

  it("works when the active line is not a match", () => {
    expect(nextMatch(MATCHES, 3, "next")).toBe(5);
    expect(nextMatch(MATCHES, 3, "previous")).toBe(2);
    expect(nextMatch(MATCHES, 7, "previous")).toBe(5);
  });

  it("returns null without matches", () => {
    expect(nextMatch([], 3, "next")).toBeNull();
    expect(nextMatch([], null, "previous")).toBeNull();
  });

  it("stays on a single match", () => {
    expect(nextMatch([4], 4, "next")).toBe(4);
    expect(nextMatch([4], 4, "previous")).toBe(4);
  });
});

describe("matchPosition", () => {
  it("is the one-based position of the active match", () => {
    expect(matchPosition(MATCHES, 5)).toBe(2);
  });

  it("is null when the active line is not a match or missing", () => {
    expect(matchPosition(MATCHES, 3)).toBeNull();
    expect(matchPosition(MATCHES, null)).toBeNull();
  });
});

describe("findMatches", () => {
  it("finds lines ignoring case", () => {
    expect(findMatches(["Page 1", "text", "PAGE 2"], "page", false).indices).toEqual([0, 2]);
  });
});

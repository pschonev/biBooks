import { describe, expect, it } from "vitest";
import { summarizeDownload, withFileProgress } from "./downloadProgress";

const EXPECTED = { a: 100, b: 300 };

describe("summarizeDownload", () => {
  it("starts at zero using the expected sizes", () => {
    expect(summarizeDownload(new Map(), EXPECTED)).toEqual({
      loaded: 0,
      total: 400,
      fraction: 0,
    });
  });

  it("prefers real sizes and caps loaded bytes at the size", () => {
    let files = withFileProgress(new Map(), "a", 50, 200);
    files = withFileProgress(files, "b", 999, 300);
    expect(summarizeDownload(files, EXPECTED)).toEqual({
      loaded: 350,
      total: 500,
      fraction: 0.7,
    });
  });

  it("falls back to the expected size when the real size is unknown", () => {
    const files = withFileProgress(new Map(), "a", 100, 0);
    expect(summarizeDownload(files, EXPECTED).fraction).toBe(0.25);
  });
});

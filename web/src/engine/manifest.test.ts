import { describe, expect, it } from "vitest";
import { parseDtype, parseMaxTokens, tokenizerOptions } from "./manifest";

describe("runtime manifest", () => {
  it("accepts a positive whole number of tokens", () => {
    expect(parseMaxTokens(128)).toBe(128);
    expect(() => parseMaxTokens(undefined)).toThrow(/maxTokens/);
    expect(() => parseMaxTokens(0)).toThrow(/maxTokens/);
    expect(() => parseMaxTokens(12.5)).toThrow(/maxTokens/);
    expect(() => parseMaxTokens("128")).toThrow(/maxTokens/);
  });

  it("truncates and pads to the manifest length", () => {
    expect(tokenizerOptions(128)).toEqual({
      padding: true,
      truncation: true,
      max_length: 128,
    });
  });

  it("rejects an unknown dtype", () => {
    expect(parseDtype("q8")).toBe("q8");
    expect(() => parseDtype("q3")).toThrow(/dtype/);
  });
});

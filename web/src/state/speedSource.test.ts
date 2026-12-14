import { describe, expect, it } from "vitest";
import { chooseSpeedSource } from "./speedSource";

describe("chooseSpeedSource", () => {
  it("uses the built-in sample only without texts", () => {
    expect(chooseSpeedSource(false, null)).toEqual({ kind: "builtin" });
    expect(chooseSpeedSource(false, { count: 3 })).toEqual({ kind: "builtin" });
  });

  it("waits for the passages of the user's texts instead of falling back", () => {
    expect(chooseSpeedSource(true, null)).toEqual({ kind: "pending" });
  });

  it("uses the passages of the user's texts once they are known", () => {
    const ready = { count: 5371 };
    expect(chooseSpeedSource(true, ready)).toEqual({ kind: "texts", value: ready });
  });
});

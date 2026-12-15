import { describe, expect, it } from "vitest";
import { effectiveTheme, parseTheme, toggledTheme } from "./theme";

describe("parseTheme", () => {
  it("accepts the two explicit themes", () => {
    expect(parseTheme("light")).toBe("light");
    expect(parseTheme("dark")).toBe("dark");
  });

  it("falls back to following the system", () => {
    expect(parseTheme(null)).toBe("system");
    expect(parseTheme("system")).toBe("system");
    expect(parseTheme("sepia")).toBe("system");
  });
});

describe("toggling", () => {
  it("resolves the system theme from the OS preference", () => {
    expect(effectiveTheme("system", true)).toBe("dark");
    expect(effectiveTheme("system", false)).toBe("light");
    expect(effectiveTheme("light", true)).toBe("light");
    expect(effectiveTheme("dark", false)).toBe("dark");
  });

  it("switches to the opposite of the effective theme", () => {
    expect(toggledTheme("light")).toBe("dark");
    expect(toggledTheme("dark")).toBe("light");
    expect(toggledTheme(effectiveTheme("system", true))).toBe("light");
  });
});

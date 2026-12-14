import { describe, expect, it } from "vitest";
import { focusLost, historyShortcut, isTypingTarget } from "./keyboard";

const NONE = { metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };

describe("history shortcuts", () => {
  it("maps Ctrl or Cmd with Z, Shift+Z and Y", () => {
    expect(historyShortcut({ ...NONE, key: "z", ctrlKey: true })).toBe("undo");
    expect(historyShortcut({ ...NONE, key: "Z", metaKey: true })).toBe("undo");
    expect(historyShortcut({ ...NONE, key: "Z", ctrlKey: true, shiftKey: true })).toBe("redo");
    expect(historyShortcut({ ...NONE, key: "y", ctrlKey: true })).toBe("redo");
  });

  it("ignores plain keys, Alt chords and other letters", () => {
    expect(historyShortcut({ ...NONE, key: "z" })).toBeNull();
    expect(historyShortcut({ ...NONE, key: "z", ctrlKey: true, altKey: true })).toBeNull();
    expect(historyShortcut({ ...NONE, key: "a", ctrlKey: true })).toBeNull();
    expect(historyShortcut({ ...NONE, key: "y", ctrlKey: true, shiftKey: true })).toBeNull();
  });
});

describe("typing targets", () => {
  it("recognises text fields and editable content only", () => {
    expect(isTypingTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTypingTarget({ tagName: "INPUT", type: "text" })).toBe(true);
    expect(isTypingTarget({ tagName: "input" })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(isTypingTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTypingTarget({ tagName: "BODY" })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
    expect(isTypingTarget("input")).toBe(false);
  });
});

describe("lost focus", () => {
  it("is true for the body, nothing and disabled controls", () => {
    expect(focusLost(null)).toBe(true);
    expect(focusLost({ tagName: "BODY" })).toBe(true);
    expect(focusLost({ tagName: "BUTTON", disabled: true })).toBe(true);
    expect(focusLost({ tagName: "BUTTON" })).toBe(false);
    expect(focusLost({ tagName: "DIV" })).toBe(false);
  });
});

export type HistoryShortcut = "undo" | "redo";

export interface KeyChord {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export interface FocusedElement {
  tagName: string;
  disabled?: boolean;
}

const NON_TEXT_INPUTS: ReadonlySet<string> = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

export function historyShortcut(event: KeyChord): HistoryShortcut | null {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && !event.shiftKey) return "redo";
  return null;
}

export function isTypingTarget(target: unknown): boolean {
  if (typeof target !== "object" || target === null) return false;
  if ("isContentEditable" in target && target.isContentEditable === true) return true;
  if (!("tagName" in target) || typeof target.tagName !== "string") return false;
  const tag = target.tagName.toUpperCase();
  if (tag === "TEXTAREA") return true;
  if (tag !== "INPUT") return false;
  const type = "type" in target && typeof target.type === "string" ? target.type : "text";
  return !NON_TEXT_INPUTS.has(type.toLowerCase());
}

export function focusLost(active: FocusedElement | null): boolean {
  if (active === null || active.tagName.toUpperCase() === "BODY") return true;
  return active.disabled === true;
}

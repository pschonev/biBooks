import { useEffect } from "react";
import { historyShortcut, isTypingTarget } from "./state/keyboard";

export function useHistoryShortcut(
  enabled: boolean,
  onUndo: () => void,
  onRedo: () => void,
): void {
  useEffect(() => {
    if (!enabled) return;
    const listen = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTypingTarget(event.target)) return;
      const shortcut = historyShortcut(event);
      if (shortcut === null) return;
      event.preventDefault();
      if (shortcut === "undo") onUndo();
      else onRedo();
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [enabled, onUndo, onRedo]);
}

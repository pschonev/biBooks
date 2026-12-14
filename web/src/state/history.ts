export interface History<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
}

export type HistoryAction<T> =
  | { type: "commit"; next: T }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset"; present: T };

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

export function canUndo<T>(history: History<T>): boolean {
  return history.past.length > 0;
}

export function canRedo<T>(history: History<T>): boolean {
  return history.future.length > 0;
}

export function historyReducer<T>(
  history: History<T>,
  action: HistoryAction<T>,
): History<T> {
  switch (action.type) {
    case "commit":
      if (action.next === history.present) return history;
      return {
        past: [...history.past, history.present],
        present: action.next,
        future: [],
      };
    case "undo":
      if (!canUndo(history)) return history;
      return {
        past: history.past.slice(0, -1),
        present: history.past[history.past.length - 1],
        future: [history.present, ...history.future],
      };
    case "redo":
      if (!canRedo(history)) return history;
      return {
        past: [...history.past, history.present],
        present: history.future[0],
        future: history.future.slice(1),
      };
    case "reset":
      return createHistory(action.present);
  }
}

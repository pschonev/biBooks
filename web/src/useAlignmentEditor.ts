import { type Dispatch, useState } from "react";
import {
  type EditKind,
  type PairSide,
  assertValidAlignment,
  clampSelection,
  defaultSplit,
  detachSide,
  isValidSplit,
  mergeWithNext,
  moveToNext,
  moveToPrevious,
  selectionAfter,
  setApproved,
  splitPair,
} from "./state/alignment";
import type { AlignmentHistory, AppAction } from "./state/app";
import { canRedo, canUndo } from "./state/history";
import type { ProjectPair } from "./state/project";

export interface SplitDraft {
  source: number;
  target: number;
}

export interface AlignmentEditor {
  pairs: ProjectPair[];
  selected: number | null;
  splitting: SplitDraft | null;
  error: string | null;
  undoable: boolean;
  redoable: boolean;
  select: (index: number | null) => void;
  movePrevious: (side: PairSide) => void;
  moveNext: (side: PairSide) => void;
  join: () => void;
  startSplit: () => void;
  setCut: (side: PairSide, cut: number) => void;
  confirmSplit: () => void;
  cancelSplit: () => void;
  separate: (side: PairSide) => void;
  approve: (approved: boolean) => void;
  undo: () => void;
  redo: () => void;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function useAlignmentEditor(
  history: AlignmentHistory,
  sourceCount: number,
  targetCount: number,
  dispatch: Dispatch<AppAction>,
): AlignmentEditor {
  const pairs = history.present;
  const [selection, setSelection] = useState<number | null>(null);
  const [splitting, setSplitting] = useState<SplitDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selected = clampSelection(selection, pairs.length);

  const commit = (
    kind: EditKind,
    index: number,
    change: (current: ProjectPair[]) => ProjectPair[],
  ): void => {
    try {
      const next = change(pairs);
      assertValidAlignment(next, sourceCount, targetCount);
      dispatch({ type: "alignEdit", action: { type: "commit", next } });
      setError(null);
      setSplitting(null);
      setSelection(selectionAfter(kind, index, pairs.length, next.length));
    } catch (err) {
      setError(errorText(err));
    }
  };

  const travel = (type: "undo" | "redo"): void => {
    setSplitting(null);
    setError(null);
    dispatch({ type: "alignEdit", action: { type } });
  };

  const withSelected = (change: (index: number) => void): void => {
    if (selected !== null) change(selected);
  };

  return {
    pairs,
    selected,
    splitting,
    error,
    undoable: canUndo(history),
    redoable: canRedo(history),
    select: (index) => {
      setSelection(index);
      setSplitting(null);
      setError(null);
    },
    movePrevious: (side) =>
      withSelected((i) =>
        commit("previous", i, (current) => moveToPrevious(current, i, side)),
      ),
    moveNext: (side) =>
      withSelected((i) => commit("next", i, (current) => moveToNext(current, i, side))),
    join: () =>
      withSelected((i) => commit("join", i, (current) => mergeWithNext(current, i))),
    startSplit: () =>
      withSelected((i) => {
        const [source, target] = defaultSplit(pairs[i]);
        setError(null);
        setSplitting({ source, target });
      }),
    setCut: (side, cut) =>
      setSplitting((draft) => (draft === null ? null : { ...draft, [side]: cut })),
    confirmSplit: () =>
      withSelected((i) => {
        if (splitting === null || !isValidSplit(pairs[i], splitting.source, splitting.target)) {
          return;
        }
        commit("split", i, (current) =>
          splitPair(current, i, splitting.source, splitting.target),
        );
      }),
    cancelSplit: () => setSplitting(null),
    separate: (side) =>
      withSelected((i) =>
        commit("separate", i, (current) => detachSide(current, i, side)),
      ),
    approve: (approved) =>
      withSelected((i) =>
        commit("approve", i, (current) => setApproved(current, i, approved)),
      ),
    undo: () => travel("undo"),
    redo: () => travel("redo"),
  };
}

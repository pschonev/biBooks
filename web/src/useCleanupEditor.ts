import { type Dispatch, useMemo, useState } from "react";
import {
  type AppAction,
  type SideData,
  type SideKey,
} from "./state/app";
import {
  type Availability,
  availability,
  singleIndex,
} from "./state/actions";
import {
  deleteSentences,
  editLine,
  markChapter,
  mergeSentences,
  restoreDeleted,
  skipEnd,
  skipStart,
  splitEdited,
  titleToChapter,
  unmarkChapter,
} from "./state/cleanup";
import type { LineDraft } from "./state/format";
import { canRedo, canUndo, historyReducer } from "./state/history";
import { MATCHED_WARNING } from "./state/messages";
import type { SideState } from "./state/project";
import { canKeepAlignment } from "./state/remap";
import {
  type Direction,
  type SearchResult,
  findMatches,
  matchPosition,
  nextMatch,
} from "./state/search";
import {
  NO_SELECTION,
  type Selection,
  selectAll,
  selectIndices,
  sortedSelection,
} from "./state/selection";

export interface ChapterDraft {
  indices: number[];
  startAt: number | null;
  title: string;
}

export interface CleanupEditor {
  side: SideState;
  selection: Selection;
  selected: number[];
  editing: number | null;
  chapterDraft: ChapterDraft | null;
  query: string;
  usePattern: boolean;
  search: SearchResult;
  matches: ReadonlySet<number>;
  matchPosition: number | null;
  can: Availability;
  undoable: boolean;
  redoable: boolean;
  error: string | null;
  setSelection: (selection: Selection) => void;
  setQuery: (query: string) => void;
  setUsePattern: (value: boolean) => void;
  selectMatches: () => void;
  jumpToMatch: (direction: Direction) => void;
  selectEverything: () => void;
  deleteSelected: () => void;
  deleteBefore: () => void;
  deleteAfter: () => void;
  restore: (which: number[]) => void;
  startEdit: () => void;
  startEditAt: (index: number) => void;
  cancelEdit: () => void;
  saveEdit: (draft: LineDraft) => void;
  splitEditing: (draft: LineDraft, cursor: number) => void;
  merge: () => void;
  startChapter: () => void;
  startChapterHere: () => void;
  cancelChapter: () => void;
  setChapterTitle: (title: string) => void;
  saveChapter: () => void;
  unmark: () => void;
  undo: () => void;
  redo: () => void;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function nearestSelection(next: SideState, index: number): Selection {
  if (next.sentences.length === 0) return NO_SELECTION;
  return selectIndices([Math.min(index, next.sentences.length - 1)]);
}

export function useCleanupEditor(
  sideKey: SideKey,
  data: SideData,
  dispatch: Dispatch<AppAction>,
  matched: boolean,
): CleanupEditor {
  const side = data.history.present;
  const [selection, setSelection] = useState<Selection>(NO_SELECTION);
  const [editing, setEditing] = useState<number | null>(null);
  const [chapterDraft, setChapterDraft] = useState<ChapterDraft | null>(null);
  const [query, setQuery] = useState("");
  const [usePattern, setUsePattern] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = sortedSelection(selection);
  const only = singleIndex(selected);
  const search = useMemo(
    () => findMatches(side.sentences, query, usePattern),
    [side.sentences, query, usePattern],
  );
  const matches = useMemo(() => new Set(search.indices), [search]);

  const commit = (
    change: (current: SideState) => SideState,
    afterSelection: (next: SideState) => Selection,
  ): boolean => {
    try {
      const next = change(side);
      setError(null);
      if (next === side) return true;
      const dropsMatching =
        next.sentences !== side.sentences && !canKeepAlignment(side, next);
      if (matched && dropsMatching && !window.confirm(MATCHED_WARNING)) return false;
      dispatch({
        type: "edit",
        side: sideKey,
        action: { type: "commit", next },
      });
      setSelection(afterSelection(next));
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };

  const history = (type: "undo" | "redo") => {
    const target = historyReducer(data.history, { type }).present;
    const dropsMatching =
      target.sentences !== side.sentences && !canKeepAlignment(side, target);
    if (matched && dropsMatching && !window.confirm(MATCHED_WARNING)) return;
    setEditing(null);
    setChapterDraft(null);
    setSelection(NO_SELECTION);
    setError(null);
    dispatch({ type: "edit", side: sideKey, action: { type } });
  };

  const keepSelection = (next: SideState): Selection =>
    only === null ? NO_SELECTION : nearestSelection(next, only);
  const can = availability(side, selected);

  return {
    side,
    selection,
    selected,
    editing,
    chapterDraft,
    query,
    usePattern,
    search,
    matches,
    matchPosition: matchPosition(search.indices, selection.active),
    can,
    undoable: canUndo(data.history),
    redoable: canRedo(data.history),
    error,
    setSelection: (next) => {
      setSelection(next);
      setError(null);
    },
    setQuery,
    setUsePattern,
    selectMatches: () => setSelection(selectIndices(search.indices)),
    jumpToMatch: (direction) => {
      const index = nextMatch(search.indices, selection.active, direction);
      if (index === null) return;
      setSelection(selectIndices([index]));
      setError(null);
    },
    selectEverything: () => setSelection(selectAll(side.sentences.length)),
    deleteSelected: () => {
      if (selected.length === 0) return;
      commit(
        (current) => deleteSentences(current, selected),
        (next) => nearestSelection(next, selected[0]),
      );
    },
    deleteBefore: () => {
      if (only === null) return;
      commit(
        (current) => skipStart(current, only),
        (next) => nearestSelection(next, 0),
      );
    },
    deleteAfter: () => {
      if (only === null) return;
      commit(
        (current) => skipEnd(current, current.sentences.length - 1 - only),
        (next) => nearestSelection(next, next.sentences.length - 1),
      );
    },
    restore: (which) => {
      commit(
        (current) => restoreDeleted(current, which),
        (next) => {
          const step = next.cleanup[next.cleanup.length - 1];
          return step.type === "restore_sentences"
            ? selectIndices(step.indices)
            : NO_SELECTION;
        },
      );
    },
    startEdit: () => {
      if (only === null) return;
      setChapterDraft(null);
      setEditing(only);
    },
    startEditAt: (index) => {
      setChapterDraft(null);
      setSelection(selectIndices([index]));
      setEditing(index);
    },
    cancelEdit: () => setEditing(null),
    saveEdit: (draft) => {
      if (editing === null) return;
      const index = editing;
      if (
        commit(
          (current) => editLine(current, index, draft),
          () => selectIndices([index]),
        )
      ) {
        setEditing(null);
      }
    },
    splitEditing: (draft, cursor) => {
      if (editing === null) return;
      const index = editing;
      if (
        commit(
          (current) => splitEdited(current, index, draft, cursor),
          () => selectIndices([index]),
        )
      ) {
        setEditing(null);
      }
    },
    merge: () => {
      if (only === null) return;
      commit((current) => mergeSentences(current, only), keepSelection);
    },
    startChapter: () => {
      if (!can.chapter) return;
      setEditing(null);
      setChapterDraft({
        indices: selected,
        startAt: null,
        title: selected.map((i) => side.sentences[i]).join(" "),
      });
    },
    startChapterHere: () => {
      if (!can.startHere || only === null) return;
      setEditing(null);
      setChapterDraft({ indices: [], startAt: only, title: "" });
    },
    cancelChapter: () => setChapterDraft(null),
    setChapterTitle: (title) =>
      setChapterDraft((draft) => (draft === null ? null : { ...draft, title })),
    saveChapter: () => {
      if (chapterDraft === null) return;
      const { indices, startAt, title } = chapterDraft;
      if (startAt !== null) {
        if (title.trim() === "") return;
        if (
          commit(
            (current) => markChapter(current, startAt, title),
            (next) => nearestSelection(next, startAt),
          )
        ) {
          setChapterDraft(null);
        }
        return;
      }
      if (
        commit(
          (current) => titleToChapter(current, indices, title),
          (next) => nearestSelection(next, indices[0]),
        )
      ) {
        setChapterDraft(null);
      }
    },
    unmark: () => {
      if (only === null) return;
      commit((current) => unmarkChapter(current, only), keepSelection);
    },
    undo: () => history("undo"),
    redo: () => history("redo"),
  };
}

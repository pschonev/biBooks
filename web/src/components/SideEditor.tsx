import { type Dispatch, useId } from "react";
import type { AppAction, SideData, SideKey } from "../state/app";
import { useCleanupEditor } from "../useCleanupEditor";
import { useHistoryShortcut } from "../useHistoryShortcut";
import { CleanupToolbar } from "./CleanupToolbar";
import { LineList } from "./LineList";
import { SearchBox } from "./SearchBox";
import { BUTTON_SMALL, CARD, ERROR_TEXT, INPUT, MUTED } from "./ui";

interface SideEditorProps {
  sideKey: SideKey;
  title: string;
  data: SideData;
  matched: boolean;
  shortcutsActive: boolean;
  onActivate: () => void;
  dispatch: Dispatch<AppAction>;
}

export function SideEditor({
  sideKey,
  title,
  data,
  matched,
  shortcutsActive,
  onActivate,
  dispatch,
}: SideEditorProps) {
  const editor = useCleanupEditor(sideKey, data, dispatch, matched);
  useHistoryShortcut(shortcutsActive, editor.undo, editor.redo);
  const titleId = useId();
  const draft = editor.chapterDraft;
  const lines = editor.side.sentences.length;
  const chapters = editor.side.chapter_starts.length;
  const deleted = editor.side.deleted.length;

  return (
    <section
      aria-labelledby={titleId}
      onFocusCapture={onActivate}
      onPointerDownCapture={onActivate}
      className={`${CARD} min-w-0 space-y-3`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        <p className={`text-sm ${MUTED}`}>
          {lines.toLocaleString()} lines, {chapters.toLocaleString()}{" "}
          {chapters === 1 ? "chapter" : "chapters"}
          {deleted > 0 && ` · ${deleted.toLocaleString()} deleted`}
        </p>
      </div>
      <CleanupToolbar editor={editor} />
      <SearchBox editor={editor} />
      {draft !== null && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-lg bg-indigo-50 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            editor.saveChapter();
          }}
        >
          <label className="min-w-40 flex-1 text-sm font-medium">
            {draft.startAt === null
              ? `Chapter title (replaces ${
                  draft.indices.length === 1
                    ? `line ${draft.indices[0] + 1}`
                    : `lines ${draft.indices[0] + 1} to ${draft.indices[draft.indices.length - 1] + 1}`
                })`
              : `Chapter title (starts at line ${draft.startAt + 1})`}
            <input
              type="text"
              value={draft.title}
              onChange={(event) => editor.setChapterTitle(event.target.value)}
              autoFocus
              onKeyDown={(event) => {
                if (event.key === "Escape") editor.cancelChapter();
              }}
              className={`${INPUT} mt-1`}
            />
          </label>
          <button
            type="submit"
            disabled={draft.startAt !== null && draft.title.trim() === ""}
            className={BUTTON_SMALL}
          >
            Create chapter
          </button>
          <button type="button" onClick={editor.cancelChapter} className={BUTTON_SMALL}>
            Cancel
          </button>
        </form>
      )}
      {editor.error !== null && (
        <p role="alert" className={ERROR_TEXT}>
          {editor.error}
        </p>
      )}
      <LineList editor={editor} label={`${title}: lines`} />
      <p className={`text-xs ${MUTED}`}>
        Click a line to select it. Shift-click selects a range, Ctrl or Cmd-click
        adds single lines. Double-click or press Enter to edit the
        text, its formatting and its footnotes.
      </p>
    </section>
  );
}

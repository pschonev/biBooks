import { type Dispatch, type KeyboardEvent, useId } from "react";
import type { AppAction, SideData, SideKey } from "../state/app";
import { useCleanupEditor } from "../useCleanupEditor";
import { CleanupToolbar } from "./CleanupToolbar";
import { LineList } from "./LineList";
import { SearchBox } from "./SearchBox";
import { BUTTON_SMALL, CARD, ERROR_TEXT, INPUT, MUTED } from "./ui";

interface SideEditorProps {
  sideKey: SideKey;
  title: string;
  data: SideData;
  dispatch: Dispatch<AppAction>;
}

export function SideEditor({ sideKey, title, data, dispatch }: SideEditorProps) {
  const editor = useCleanupEditor(sideKey, data, dispatch);
  const titleId = useId();
  const draft = editor.chapterDraft;
  const lines = editor.side.sentences.length;
  const chapters = editor.side.chapter_starts.length;

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      return;
    }
    if (!(event.metaKey || event.ctrlKey)) return;
    const key = event.key.toLowerCase();
    if (key === "z" && event.shiftKey) editor.redo();
    else if (key === "z") editor.undo();
    else if (key === "y") editor.redo();
    else return;
    event.preventDefault();
  };

  return (
    <section
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      className={`${CARD} min-w-0 space-y-3`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        <p className={`text-sm ${MUTED}`}>
          {lines.toLocaleString()} lines, {chapters.toLocaleString()}{" "}
          {chapters === 1 ? "chapter" : "chapters"}
        </p>
      </div>
      <CleanupToolbar editor={editor} />
      <SearchBox editor={editor} />
      {draft !== null && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-lg bg-indigo-50 p-3 dark:bg-indigo-950/40"
          onSubmit={(event) => {
            event.preventDefault();
            editor.saveChapter();
          }}
        >
          <label className="min-w-40 flex-1 text-sm font-medium">
            Chapter title for line {draft.index + 1}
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
          <button type="submit" className={BUTTON_SMALL}>
            Save chapter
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
        adds single lines. Double-click or press Enter to edit.
      </p>
    </section>
  );
}

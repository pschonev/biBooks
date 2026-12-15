import { Bookmark, RotateCcw } from "lucide-react";
import { type KeyboardEvent, type MouseEvent, useRef, useState } from "react";
import { BUTTON_SMALL, INPUT, MUTED } from "./ui";

interface LineRowProps {
  index: number;
  text: string;
  selected: boolean;
  matched: boolean;
  chapterTitle: string | null;
  onSelect: (index: number, event: MouseEvent) => void;
  onEdit: (index: number) => void;
}

export function LineRow({
  index,
  text,
  selected,
  matched,
  chapterTitle,
  onSelect,
  onEdit,
}: LineRowProps) {
  const tint = selected
    ? "bg-indigo-100 shadow-[inset_3px_0_0_var(--color-indigo-600)]"
    : matched
      ? "bg-amber-100 dark:bg-amber-950/50"
      : "hover:bg-slate-50 dark:hover:bg-slate-900";
  return (
    <div
      role="option"
      aria-selected={selected}
      onMouseDown={(event) => {
        if (event.shiftKey) event.preventDefault();
      }}
      onClick={(event) => onSelect(index, event)}
      onDoubleClick={() => onEdit(index)}
      className={`flex cursor-pointer gap-3 border-b border-slate-100 px-3 py-2 text-sm dark:border-slate-900 ${tint}`}
    >
      <span className="w-12 shrink-0 text-right tabular-nums text-slate-600 dark:text-slate-400">
        {index + 1}
      </span>
      <div className="min-w-0 flex-1">
        {chapterTitle !== null && (
          <span className="mb-1 inline-flex max-w-full items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-xs font-medium text-screen">
            <Bookmark className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">Chapter: {chapterTitle}</span>
          </span>
        )}
        <p className="break-words">{text}</p>
      </div>
    </div>
  );
}

const DELETED_ROW =
  "flex items-start gap-3 border-b border-slate-100 px-3 py-2 text-sm dark:border-slate-900";
const ICON = "h-3.5 w-3.5";

interface DeletedRowProps {
  text: string;
  onRestore: () => void;
}

export function DeletedRow({ text, onRestore }: DeletedRowProps) {
  return (
    <div className={DELETED_ROW}>
      <span className="w-12 shrink-0" aria-hidden="true" />
      <p className={`min-w-0 flex-1 break-words line-through opacity-50 ${MUTED}`}>
        {text}
      </p>
      <button type="button" onClick={onRestore} className={BUTTON_SMALL}>
        <RotateCcw className={ICON} aria-hidden="true" />
        Restore
      </button>
    </div>
  );
}

interface DeletedRunRowProps {
  count: number;
  open: boolean;
  onToggle: () => void;
  onRestoreAll: () => void;
}

export function DeletedRunRow({ count, open, onToggle, onRestoreAll }: DeletedRunRowProps) {
  return (
    <div className={DELETED_ROW}>
      <span className="w-12 shrink-0" aria-hidden="true" />
      <p className={`min-w-0 flex-1 ${MUTED}`}>{count.toLocaleString()} lines deleted</p>
      <button type="button" onClick={onToggle} aria-expanded={open} className={BUTTON_SMALL}>
        {open ? "Hide" : "Show"}
      </button>
      <button type="button" onClick={onRestoreAll} className={BUTTON_SMALL}>
        <RotateCcw className={ICON} aria-hidden="true" />
        Restore all
      </button>
    </div>
  );
}

interface EditRowProps {
  index: number;
  text: string;
  onSave: (text: string) => void;
  onCancel: () => void;
  onSplit: (draft: string, cursor: number) => void;
}

export function EditRow({ index, text, onSave, onCancel, onSplit }: EditRowProps) {
  const [draft, setDraft] = useState(text);
  const field = useRef<HTMLTextAreaElement>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation();
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      onSave(draft);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    }
  };

  return (
    <div className="space-y-2 border-b border-slate-100 bg-indigo-50 px-3 py-2 dark:border-slate-900">
      <label htmlFor={`edit-line-${index}`} className="text-xs font-medium">
        Editing line {index + 1}. Press Enter to save or Esc to cancel.
      </label>
      <textarea
        id={`edit-line-${index}`}
        ref={field}
        autoFocus
        rows={3}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        className={INPUT}
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onSave(draft)} className={BUTTON_SMALL}>
          Save
        </button>
        <button type="button" onClick={onCancel} className={BUTTON_SMALL}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => onSplit(draft, field.current?.selectionStart ?? 0)}
          className={BUTTON_SMALL}
        >
          Split here
        </button>
      </div>
    </div>
  );
}

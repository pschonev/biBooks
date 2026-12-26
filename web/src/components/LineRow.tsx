import { Bookmark, RotateCcw } from "lucide-react";
import { type MouseEvent, useState } from "react";
import type { Mark, Notes } from "../state/project";
import { FormattedText } from "./FormattedText";
import { BUTTON_SMALL, MUTED } from "./ui";

interface LineRowProps {
  index: number;
  text: string;
  marks: readonly Mark[];
  notes: Notes;
  selected: boolean;
  matched: boolean;
  chapterTitle: string | null;
  onSelect: (index: number, event: MouseEvent) => void;
  onEdit: (index: number) => void;
}

export function LineRow({
  index,
  text,
  marks,
  notes,
  selected,
  matched,
  chapterTitle,
  onSelect,
  onEdit,
}: LineRowProps) {
  const [openNote, setOpenNote] = useState<string | null>(null);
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
        <p className="break-words">
          <FormattedText
            text={text}
            marks={marks}
            notes={notes}
            onNote={(note) => setOpenNote(openNote === note ? null : note)}
          />
        </p>
        {openNote !== null && marks.some(([, , , note]) => note === openNote) && (
          <div className={`mt-1 border-l-2 border-indigo-600 pl-2 text-xs ${MUTED}`}>
            {(notes[openNote] ?? []).map((paragraph, i) => (
              <p key={i} className="break-words">
                <FormattedText text={paragraph.text} marks={paragraph.marks} notes={notes} />
              </p>
            ))}
          </div>
        )}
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

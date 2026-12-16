import {
  ArrowDownToLine,
  ArrowUpToLine,
  BookmarkMinus,
  BookmarkPlus,
  Merge,
  Pencil,
  Redo2,
  Trash2,
  Undo2,
} from "lucide-react";
import type { ReactNode } from "react";
import type { CleanupEditor } from "../useCleanupEditor";
import { BUTTON_SMALL } from "./ui";

interface ToolButtonProps {
  label: string;
  title: string;
  icon: ReactNode;
  disabled: boolean;
  onClick: () => void;
}

function ToolButton({ label, title, icon, disabled, onClick }: ToolButtonProps) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={BUTTON_SMALL}
    >
      {icon}
      {label}
    </button>
  );
}

const ICON = "h-3.5 w-3.5";

export function CleanupToolbar({ editor }: { editor: CleanupEditor }) {
  const { can } = editor;
  return (
    <div role="toolbar" aria-label="Edit lines" className="flex flex-wrap gap-1.5">
      <ToolButton
        label="Undo"
        title="Undo (Ctrl+Z)"
        icon={<Undo2 className={ICON} aria-hidden="true" />}
        disabled={!editor.undoable}
        onClick={editor.undo}
      />
      <ToolButton
        label="Redo"
        title="Redo (Shift+Ctrl+Z)"
        icon={<Redo2 className={ICON} aria-hidden="true" />}
        disabled={!editor.redoable}
        onClick={editor.redo}
      />
      <ToolButton
        label="Delete"
        title="Delete the selected lines (Delete key)"
        icon={<Trash2 className={ICON} aria-hidden="true" />}
        disabled={!can.deleteLines}
        onClick={editor.deleteSelected}
      />
      <ToolButton
        label="Delete everything before"
        title="Select one line, then delete everything above it"
        icon={<ArrowUpToLine className={ICON} aria-hidden="true" />}
        disabled={!can.deleteBefore}
        onClick={editor.deleteBefore}
      />
      <ToolButton
        label="Delete everything after"
        title="Select one line, then delete everything below it"
        icon={<ArrowDownToLine className={ICON} aria-hidden="true" />}
        disabled={!can.deleteAfter}
        onClick={editor.deleteAfter}
      />
      <ToolButton
        label="Edit"
        title="Edit the selected line (Enter)"
        icon={<Pencil className={ICON} aria-hidden="true" />}
        disabled={!can.edit}
        onClick={editor.startEdit}
      />
      <ToolButton
        label="Merge with next"
        title="Join the selected line with the line below it"
        icon={<Merge className={ICON} aria-hidden="true" />}
        disabled={!can.merge}
        onClick={editor.merge}
      />
      <ToolButton
        label="Use as chapter title"
        title="Remove the selected lines and start a chapter at the line after them, named after them"
        icon={<BookmarkPlus className={ICON} aria-hidden="true" />}
        disabled={!can.chapter}
        onClick={editor.startChapter}
      />
      <ToolButton
        label="Start chapter here"
        title="Start a new chapter at the selected line and type its title"
        icon={<BookmarkPlus className={ICON} aria-hidden="true" />}
        disabled={!can.startHere}
        onClick={editor.startChapterHere}
      />
      <ToolButton
        label="Remove chapter mark"
        title="The selected line no longer starts a chapter; lines used as its title come back"
        icon={<BookmarkMinus className={ICON} aria-hidden="true" />}
        disabled={!can.unmark}
        onClick={editor.unmark}
      />
    </div>
  );
}

import { useVirtualizer } from "@tanstack/react-virtual";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import type { CleanupEditor } from "../useCleanupEditor";
import { chapterTitleAt } from "../state/actions";
import { range } from "../state/cleanup";
import { type DisplayRow, buildDisplayRows, rowOfLine } from "../state/displayRows";
import { clickSelection, moveActive } from "../state/selection";
import { marksAt } from "../state/marks";
import { EditRow } from "./EditRow";
import { DeletedRow, DeletedRunRow, LineRow } from "./LineRow";
import { FOCUS } from "./ui";

interface LineListProps {
  editor: CleanupEditor;
  label: string;
}

const ESTIMATED_ROW_HEIGHT = 56;
const OVERSCAN = 12;

function rowKey(row: DisplayRow): string {
  switch (row.kind) {
    case "line":
      return `line-${row.index}`;
    case "deleted":
      return `deleted-${row.deletedIndex}`;
    case "run":
      return `run-${row.position}`;
  }
}

export function LineList({ editor, label }: LineListProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set<number>());
  const { side, selection } = editor;
  const count = side.sentences.length;
  const rows = useMemo(
    () => buildDisplayRows(count, side.deleted, expanded),
    [count, side.deleted, expanded],
  );

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ESTIMATED_ROW_HEIGHT,
    getItemKey: (index) => rowKey(rows[index]),
    overscan: OVERSCAN,
  });

  const { active } = selection;
  useEffect(() => {
    if (active === null || active >= count) return;
    const row = rowOfLine(rows, active);
    if (row !== -1) virtualizer.scrollToIndex(row, { align: "auto" });
  }, [active, count, virtualizer]);

  const toggle = (position: number) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(position)) next.delete(position);
      else next.add(position);
      return next;
    });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const command = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (command && key === "a") {
      event.preventDefault();
      editor.selectEverything();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      editor.setSelection(moveActive(selection, delta, count, event.shiftKey));
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      editor.deleteSelected();
    } else if (event.key === "Enter") {
      event.preventDefault();
      editor.startEdit();
    } else if (event.key === "Escape") {
      editor.setSelection({ ...selection, selected: new Set<number>() });
    }
  };

  const renderRow = (row: DisplayRow) => {
    switch (row.kind) {
      case "deleted":
        return (
          <DeletedRow
            text={side.deleted[row.deletedIndex].text}
            onRestore={() => editor.restore([row.deletedIndex])}
          />
        );
      case "run":
        return (
          <DeletedRunRow
            count={row.count}
            open={row.open}
            onToggle={() => toggle(row.position)}
            onRestoreAll={() => editor.restore(range(row.first, row.first + row.count))}
          />
        );
      case "line":
        return editor.editing === row.index ? (
          <EditRow
            index={row.index}
            text={side.sentences[row.index]}
            marks={marksAt(side, row.index)}
            notes={side.notes ?? {}}
            onSave={editor.saveEdit}
            onCancel={editor.cancelEdit}
            onSplit={editor.splitEditing}
          />
        ) : (
          <LineRow
            index={row.index}
            text={side.sentences[row.index]}
            marks={marksAt(side, row.index)}
            notes={side.notes ?? {}}
            selected={selection.selected.has(row.index)}
            matched={editor.matches.has(row.index)}
            chapterTitle={chapterTitleAt(side, row.index)}
            onSelect={(index, event) =>
              editor.setSelection(
                clickSelection(selection, index, {
                  shift: event.shiftKey,
                  toggle: event.metaKey || event.ctrlKey,
                }),
              )
            }
            onEdit={editor.startEditAt}
          />
        );
    }
  };

  return (
    <div
      ref={scroller}
      role="listbox"
      aria-multiselectable="true"
      aria-label={label}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className={`h-[60vh] min-h-72 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 ${FOCUS}`}
    >
      {rows.length === 0 ? (
        <p className="p-4 text-sm text-slate-600 dark:text-slate-400">
          No lines left. Use Undo to bring them back.
        </p>
      ) : (
        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((item) => (
            <div
              key={item.key}
              data-index={item.index}
              ref={virtualizer.measureElement}
              className="absolute left-0 top-0 w-full"
              style={{ transform: `translateY(${item.start}px)` }}
            >
              {renderRow(rows[item.index])}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

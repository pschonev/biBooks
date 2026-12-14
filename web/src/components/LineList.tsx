import { useVirtualizer } from "@tanstack/react-virtual";
import { type KeyboardEvent, useEffect, useRef } from "react";
import type { CleanupEditor } from "../useCleanupEditor";
import { chapterTitleAt } from "../state/actions";
import { clickSelection, moveActive } from "../state/selection";
import { EditRow, LineRow } from "./LineRow";
import { FOCUS } from "./ui";

interface LineListProps {
  editor: CleanupEditor;
  label: string;
}

const ESTIMATED_ROW_HEIGHT = 56;
const OVERSCAN = 12;

export function LineList({ editor, label }: LineListProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const { side, selection } = editor;
  const count = side.sentences.length;

  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scroller.current,
    estimateSize: () => ESTIMATED_ROW_HEIGHT,
    overscan: OVERSCAN,
  });

  const { active } = selection;
  useEffect(() => {
    if (active !== null && active < count) {
      virtualizer.scrollToIndex(active, { align: "auto" });
    }
  }, [active, count, virtualizer]);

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
      {count === 0 ? (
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
              {editor.editing === item.index ? (
                <EditRow
                  index={item.index}
                  text={side.sentences[item.index]}
                  onSave={editor.saveEdit}
                  onCancel={editor.cancelEdit}
                  onSplit={editor.splitEditing}
                />
              ) : (
                <LineRow
                  index={item.index}
                  text={side.sentences[item.index]}
                  selected={selection.selected.has(item.index)}
                  matched={editor.matches.has(item.index)}
                  chapterTitle={chapterTitleAt(side, item.index)}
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
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

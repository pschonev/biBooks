import { useVirtualizer } from "@tanstack/react-virtual";
import { Redo2, Undo2 } from "lucide-react";
import {
  type Dispatch,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { joinSentences } from "../state/alignment";
import {
  type AlignmentHistory,
  type AppAction,
  type AppState,
  type SideData,
  sideSentences,
} from "../state/app";
import { focusLost } from "../state/keyboard";
import { joinMarks } from "../state/marks";
import { certaintyOf, summarize, verdictOf } from "../state/quality";
import {
  describeSpot,
  findSpots,
  spotIndexAt,
  spotRows,
  stepSpot,
} from "../state/spots";
import { chapterStartMap, pairChapterTitle, rowPosition, visibleRows } from "../state/view";
import { useAlignmentEditor } from "../useAlignmentEditor";
import { useHistoryShortcut } from "../useHistoryShortcut";
import { PairEditor } from "./PairEditor";
import { PairRow, type PairText } from "./PairRow";
import { QualityCard } from "./QualityCard";
import { SpotsPanel } from "./SpotsPanel";
import { BUTTON_SMALL, ERROR_TEXT, FOCUS, MUTED } from "./ui";

interface ReviewStepProps {
  state: AppState;
  history: AlignmentHistory;
  dispatch: Dispatch<AppAction>;
}

const ESTIMATED_ROW_HEIGHT = 110;
const OVERSCAN = 8;

function pairText(side: SideData, indices: readonly number[]): PairText {
  const { sentences, marks, notes } = side.history.present;
  return {
    text: joinSentences(sentences, indices),
    marks: joinMarks(sentences, marks, indices),
    notes: notes ?? {},
  };
}

export function ReviewStep({ state, history, dispatch }: ReviewStepProps) {
  const source = sideSentences(state.source);
  const target = sideSentences(state.target);
  const editor = useAlignmentEditor(history, source.length, target.length, dispatch);
  const { pairs } = editor;
  const report = useMemo(() => summarize(pairs), [pairs]);
  const spots = useMemo(() => findSpots(pairs), [pairs]);
  const spotSet = useMemo(() => spotRows(spots), [spots]);
  const starts = useMemo(
    () => chapterStartMap(state.source.history.present.chapter_starts),
    [state.source.history.present.chapter_starts],
  );
  const [onlySpots, setOnlySpots] = useState(false);
  const [markedRow, setMarkedRow] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const rows = useMemo(() => visibleRows(pairs, spots, onlySpots), [pairs, spots, onlySpots]);
  const markedSpot = markedRow === null ? null : spotIndexAt(spots, markedRow);
  const marked = markedSpot === null ? null : spots[markedSpot];

  const scroller = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ESTIMATED_ROW_HEIGHT,
    overscan: OVERSCAN,
  });

  const goToRow = (row: number): void => {
    const position = rowPosition(rows, row);
    if (position === null) return;
    setMarkedRow(row);
    virtualizer.scrollToIndex(position, { align: "center" });
  };

  const goToSpot = (spotIndex: number): void => {
    const spot = spots[spotIndex];
    if (spot === undefined) return;
    goToRow(spot.first);
    editor.select(spot.first);
    setAnnouncement(describeSpot(spot));
  };

  const stepSpots = (delta: 1 | -1): void => {
    const next = stepSpot(spots, markedRow, delta);
    if (next !== null) goToSpot(next);
  };

  const selected = editor.selected;
  useEffect(() => {
    if (selected === null) return;
    const position = rowPosition(rows, selected);
    if (position !== null) virtualizer.scrollToIndex(position, { align: "auto" });
  }, [selected, rows, virtualizer]);

  useHistoryShortcut(true, editor.undo, editor.redo);

  useEffect(() => {
    if (selected === null || !focusLost(document.activeElement)) return;
    const header = scroller.current?.querySelector<HTMLElement>(
      `[data-pair-header="${selected}"]`,
    );
    header?.focus({ preventScroll: true });
  }, [pairs, selected, rows]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Review the matches</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Each row is one matched pair. Skim it, and fix anything that looks wrong.
          This step is optional.
        </p>
      </div>
      <QualityCard report={report} />
      <SpotsPanel
        spots={spots}
        defaultCollapsed={verdictOf(report) === "good"}
        activeSpot={marked}
        onlySpots={onlySpots}
        onOnlySpots={setOnlySpots}
        onGo={goToSpot}
        onStep={stepSpots}
      />
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
      <section aria-label="Matched pairs" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className={`text-sm ${MUTED}`}>
            Select a row to move sentences between pairs, join, split or separate them.
          </p>
          <div role="toolbar" aria-label="Undo and redo" className="flex gap-1.5">
            <button
              type="button"
              disabled={!editor.undoable}
              onClick={editor.undo}
              title="Undo (Ctrl+Z)"
              className={BUTTON_SMALL}
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              Undo
            </button>
            <button
              type="button"
              disabled={!editor.redoable}
              onClick={editor.redo}
              title="Redo (Shift+Ctrl+Z)"
              className={BUTTON_SMALL}
            >
              <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
              Redo
            </button>
          </div>
        </div>
        {editor.error !== null && (
          <p role="alert" className={ERROR_TEXT}>
            {editor.error}
          </p>
        )}
        <div
          ref={scroller}
          tabIndex={0}
          role="region"
          aria-label="List of matched pairs"
          className={`h-[65vh] min-h-80 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 ${FOCUS}`}
        >
          {rows.length === 0 ? (
            <p className="p-4 text-sm text-slate-600 dark:text-slate-400">
              {onlySpots ? "No spots to check." : "There are no pairs."}
            </p>
          ) : (
            <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
              {virtualizer.getVirtualItems().map((item) => {
                const row = rows[item.index];
                const pair = pairs[row];
                const inMarked = marked !== null && row >= marked.first && row <= marked.last;
                return (
                  <div
                    key={item.key}
                    data-index={item.index}
                    ref={virtualizer.measureElement}
                    className="absolute left-0 top-0 w-full"
                    style={{ transform: `translateY(${item.start}px)` }}
                  >
                    <PairRow
                      index={row}
                      source={pairText(state.source, pair.source)}
                      target={pairText(state.target, pair.target)}
                      chapterTitle={pairChapterTitle(pair, starts)}
                      certainty={certaintyOf(pair, report)}
                      score={pair.score}
                      manual={pair.manual}
                      selected={editor.selected === row}
                      highlighted={inMarked}
                      onSelect={(index) => {
                        editor.select(editor.selected === index ? null : index);
                        setMarkedRow(null);
                      }}
                    >
                      <PairEditor
                        editor={editor}
                        index={row}
                        pair={pair}
                        isSpot={spotSet.has(row)}
                        sentences={{ source, target }}
                      />
                    </PairRow>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

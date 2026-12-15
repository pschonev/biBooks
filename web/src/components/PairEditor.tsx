import { ArrowDown, ArrowUp, Check, Merge, Scissors, Undo2, Unlink } from "lucide-react";
import { type PairSide, isValidSplit } from "../state/alignment";
import type { ProjectPair } from "../state/project";
import type { AlignmentEditor } from "../useAlignmentEditor";
import { BUTTON_SMALL, BUTTON_SMALL_PRIMARY, FOCUS, MUTED } from "./ui";

interface PairEditorProps {
  editor: AlignmentEditor;
  index: number;
  pair: ProjectPair;
  isSpot: boolean;
  sentences: Record<PairSide, readonly string[]>;
}

const SIDE_TITLE: Record<PairSide, string> = {
  source: "Book you are reading",
  target: "Translation",
};
const ICON = "h-3.5 w-3.5";

interface CutProps {
  side: PairSide;
  position: number;
  chosen: boolean;
  onChoose: () => void;
}

function CutButton({ side, position, chosen, onChoose }: CutProps) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      aria-label={`Cut the ${SIDE_TITLE[side].toLowerCase()} here, after ${position} ${position === 1 ? "sentence" : "sentences"}`}
      onClick={onChoose}
      className={`mx-0.5 inline-flex h-6 w-3 items-center justify-center rounded ${FOCUS} ${chosen ? "bg-indigo-600" : "bg-slate-300 hover:bg-indigo-400 dark:bg-slate-700"}`}
    />
  );
}

interface SideChipsProps {
  side: PairSide;
  pair: ProjectPair;
  sentences: readonly string[];
  editor: AlignmentEditor;
  index: number;
}

function SideChips({ side, pair, sentences, editor, index }: SideChipsProps) {
  const indices = pair[side];
  const cut = editor.splitting?.[side] ?? null;
  const last = editor.pairs.length - 1;
  return (
    <div className="min-w-0 space-y-2">
      <p className="text-xs font-medium">{SIDE_TITLE[side]}</p>
      {indices.length === 0 ? (
        <p className={`text-xs italic ${MUTED}`}>Nothing on this side</p>
      ) : (
        <div className="flex flex-wrap items-center gap-y-1.5">
          {cut !== null && (
            <CutButton
              side={side}
              position={0}
              chosen={cut === 0}
              onChoose={() => editor.setCut(side, 0)}
            />
          )}
          {indices.map((sentence, position) => (
            <span key={sentence} className="contents">
              <span className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900">
                {sentences[sentence]}
              </span>
              {cut !== null && (
                <CutButton
                  side={side}
                  position={position + 1}
                  chosen={cut === position + 1}
                  onChoose={() => editor.setCut(side, position + 1)}
                />
              )}
            </span>
          ))}
        </div>
      )}
      {cut === null && (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={indices.length === 0 || index === 0}
            onClick={() => editor.movePrevious(side)}
            title="Move the first sentence to the end of the pair above"
            className={BUTTON_SMALL}
          >
            <ArrowUp className={ICON} aria-hidden="true" />
            Move to previous pair
          </button>
          <button
            type="button"
            disabled={indices.length === 0 || index === last}
            onClick={() => editor.moveNext(side)}
            title="Move the last sentence to the start of the pair below"
            className={BUTTON_SMALL}
          >
            <ArrowDown className={ICON} aria-hidden="true" />
            Move to next pair
          </button>
        </div>
      )}
    </div>
  );
}

export function PairEditor({ editor, index, pair, isSpot, sentences }: PairEditorProps) {
  const draft = editor.splitting;
  const matched = pair.source.length > 0 && pair.target.length > 0;
  return (
    <div className="space-y-3 border-t border-indigo-200 bg-white/60 px-3 py-3">
      <div className="grid gap-4 md:grid-cols-2">
        <SideChips side="source" pair={pair} sentences={sentences.source} editor={editor} index={index} />
        <SideChips side="target" pair={pair} sentences={sentences.target} editor={editor} index={index} />
      </div>
      {draft === null ? (
        <div className="flex flex-wrap gap-1.5">
          {isSpot && (
            <button
              type="button"
              onClick={() => editor.approve(true)}
              title="Mark this pair as checked, so it is no longer listed as a spot"
              className={BUTTON_SMALL_PRIMARY}
            >
              <Check className={ICON} aria-hidden="true" />
              Looks right
            </button>
          )}
          {pair.approved && (
            <button
              type="button"
              onClick={() => editor.approve(false)}
              className={BUTTON_SMALL}
            >
              <Undo2 className={ICON} aria-hidden="true" />
              Undo approval
            </button>
          )}
          <button
            type="button"
            disabled={index === editor.pairs.length - 1}
            onClick={editor.join}
            className={BUTTON_SMALL}
          >
            <Merge className={ICON} aria-hidden="true" />
            Join with next pair
          </button>
          <button
            type="button"
            disabled={pair.source.length + pair.target.length < 2}
            onClick={editor.startSplit}
            className={BUTTON_SMALL}
          >
            <Scissors className={ICON} aria-hidden="true" />
            Split pair…
          </button>
          <button
            type="button"
            disabled={!matched}
            onClick={() => editor.separate("source")}
            title="Split the two sides into separate pairs that have no partner"
            className={BUTTON_SMALL}
          >
            <Unlink className={ICON} aria-hidden="true" />
            Separate
          </button>
        </div>
      ) : (
        <div className="space-y-2 rounded-lg bg-indigo-50 p-3">
          <p className="text-sm">
            Click between the sentences where the pair should be cut. Everything before the
            marks stays in this pair, the rest becomes the next pair.
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={!isValidSplit(pair, draft.source, draft.target)}
              onClick={editor.confirmSplit}
              className={BUTTON_SMALL_PRIMARY}
            >
              Split here
            </button>
            <button type="button" onClick={editor.cancelSplit} className={BUTTON_SMALL}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

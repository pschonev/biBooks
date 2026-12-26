import { Bookmark, Check, Pencil } from "lucide-react";
import type { ReactNode } from "react";
import type { Certainty } from "../state/quality";
import type { Mark, Notes } from "../state/project";
import { FormattedText } from "./FormattedText";
import { FOCUS } from "./ui";

export interface PairText {
  text: string;
  marks: readonly Mark[];
  notes: Notes;
}

interface PairRowProps {
  index: number;
  source: PairText;
  target: PairText;
  chapterTitle: string | null;
  certainty: Certainty;
  score: number | null;
  manual: boolean;
  selected: boolean;
  highlighted: boolean;
  onSelect: (index: number) => void;
  children?: ReactNode;
}

const CERTAINTY_TEXT: Record<Certainty, string> = {
  high: "Confident match",
  medium: "Probable match",
  low: "Uncertain match",
  none: "No partner",
  edited: "Matched by you",
  approved: "Approved by you",
};

const CERTAINTY_DOT: Record<Certainty, string> = {
  high: "bg-signal-good",
  medium: "bg-signal-warn",
  low: "bg-signal-bad",
  none: "border border-slate-500 dark:border-slate-400",
  edited: "bg-indigo-600",
  approved: "bg-indigo-600",
};

function tint(certainty: Certainty, selected: boolean, highlighted: boolean): string {
  if (highlighted) return "bg-indigo-100 ring-2 ring-inset ring-indigo-600";
  if (selected) return "bg-indigo-50 shadow-[inset_3px_0_0_var(--color-indigo-600)]";
  if (certainty === "none") return "bg-slate-50 dark:bg-slate-900";
  if (certainty === "low") return "bg-amber-50 dark:bg-amber-950/30";
  return "";
}

function scoreTip(certainty: Certainty, score: number | null): string {
  const label = CERTAINTY_TEXT[certainty];
  if (score === null) return label;
  return `${label}. Advanced: match score ${score.toFixed(3)} (lower is better)`;
}

function Cell({ label, content }: { label: string; content: PairText }) {
  return (
    <span className="block min-w-0 break-words">
      <span className="block text-xs text-slate-600 md:hidden dark:text-slate-400">{label}</span>
      {content.text === "" ? (
        <span className="italic text-slate-500 dark:text-slate-400">Nothing on this side</span>
      ) : (
        <FormattedText text={content.text} marks={content.marks} notes={content.notes} />
      )}
    </span>
  );
}

export function PairRow({
  index,
  source,
  target,
  chapterTitle,
  certainty,
  score,
  manual,
  selected,
  highlighted,
  onSelect,
  children,
}: PairRowProps) {
  return (
    <div
      className={`border-b border-slate-200 dark:border-slate-800 ${tint(certainty, selected, highlighted)}`}
    >
      <button
        type="button"
        aria-expanded={selected}
        data-pair-header={index}
        onClick={() => onSelect(index)}
        className={`block w-full px-3 py-2 text-left text-sm ${FOCUS}`}
      >
        <span className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
          <span className="tabular-nums">Pair {index + 1}</span>
          {chapterTitle !== null && (
            <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 font-medium text-screen">
              <Bookmark className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">Chapter: {chapterTitle}</span>
            </span>
          )}
          {certainty === "approved" ? (
            <span
              title={scoreTip(certainty, score)}
              className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200"
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              Approved
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5" title={scoreTip(certainty, score)}>
              <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${CERTAINTY_DOT[certainty]}`} />
              {CERTAINTY_TEXT[certainty]}
            </span>
          )}
          {manual && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              <Pencil className="h-3 w-3" aria-hidden="true" />
              Edited
            </span>
          )}
        </span>
        <span className="grid gap-2 md:grid-cols-2 md:gap-6">
          <Cell label="Book you are reading" content={source} />
          <Cell label="Translation" content={target} />
        </span>
      </button>
      {selected && children}
    </div>
  );
}

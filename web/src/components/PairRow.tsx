import { Bookmark, Pencil } from "lucide-react";
import type { ReactNode } from "react";
import type { Certainty } from "../state/quality";
import { FOCUS } from "./ui";

interface PairRowProps {
  index: number;
  sourceText: string;
  targetText: string;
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
};

const CERTAINTY_DOT: Record<Certainty, string> = {
  high: "bg-emerald-500",
  medium: "bg-yellow-400",
  low: "bg-orange-500",
  none: "border border-slate-400",
  edited: "bg-indigo-500",
};

function tint(certainty: Certainty, selected: boolean, highlighted: boolean): string {
  if (highlighted) return "bg-indigo-50 ring-2 ring-inset ring-indigo-500 dark:bg-indigo-950/40";
  if (selected) return "bg-indigo-50 dark:bg-indigo-950/30";
  if (certainty === "none") return "bg-slate-50 dark:bg-slate-900";
  if (certainty === "low") return "bg-amber-50 dark:bg-amber-950/30";
  return "";
}

function scoreTip(certainty: Certainty, score: number | null): string {
  const label = CERTAINTY_TEXT[certainty];
  if (score === null) return label;
  return `${label}. Advanced: match score ${score.toFixed(3)} (lower is better)`;
}

function Cell({ label, text }: { label: string; text: string }) {
  return (
    <span className="block min-w-0 break-words">
      <span className="block text-xs text-slate-600 md:hidden dark:text-slate-400">{label}</span>
      {text === "" ? (
        <span className="italic text-slate-500 dark:text-slate-400">Nothing on this side</span>
      ) : (
        text
      )}
    </span>
  );
}

export function PairRow({
  index,
  sourceText,
  targetText,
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
            <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 font-medium text-white">
              <Bookmark className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">Chapter: {chapterTitle}</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5" title={scoreTip(certainty, score)}>
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${CERTAINTY_DOT[certainty]}`} />
            {CERTAINTY_TEXT[certainty]}
          </span>
          {manual && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              <Pencil className="h-3 w-3" aria-hidden="true" />
              Edited
            </span>
          )}
        </span>
        <span className="grid gap-2 md:grid-cols-2 md:gap-6">
          <Cell label="Book you are reading" text={sourceText} />
          <Cell label="Translation" text={targetText} />
        </span>
      </button>
      {selected && children}
    </div>
  );
}

import { useState } from "react";
import type { Pair } from "../engine/protocol";

const PAGE_SIZE = 100;
const WEAK_FRACTION = 0.1;

interface PairsTableProps {
  pairs: Pair[];
}

function isOmission(pair: Pair): boolean {
  return pair.source_indices.length === 0 || pair.target_indices.length === 0;
}

function weakThreshold(pairs: Pair[]): number {
  const distances = pairs
    .filter((p) => !isOmission(p))
    .map((p) => p.score)
    .sort((a, b) => a - b);
  const index = Math.floor(distances.length * (1 - WEAK_FRACTION));
  return distances[index] ?? Number.POSITIVE_INFINITY;
}

function rowClass(pair: Pair, threshold: number): string {
  if (isOmission(pair)) return "bg-slate-100 dark:bg-slate-900";
  return pair.score >= threshold ? "bg-amber-50 dark:bg-amber-950/40" : "";
}

export function PairsTable({ pairs }: PairsTableProps) {
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(pairs.length / PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const start = current * PAGE_SIZE;
  const threshold = weakThreshold(pairs);
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full table-fixed text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-900">
            <tr>
              <th className="w-14 px-3 py-2">#</th>
              <th className="px-3 py-2">Source</th>
              <th className="px-3 py-2">Target</th>
              <th className="w-20 px-3 py-2" title="Cosine distance, lower is better">
                Score
              </th>
            </tr>
          </thead>
          <tbody>
            {pairs.slice(start, start + PAGE_SIZE).map((pair, i) => (
              <tr
                key={start + i}
                className={`border-t border-slate-100 align-top dark:border-slate-900 ${rowClass(pair, threshold)}`}
              >
                <td className="px-3 py-1.5 tabular-nums text-slate-400">{start + i}</td>
                <td className="break-words px-3 py-1.5">{pair.source_text}</td>
                <td className="break-words px-3 py-1.5">{pair.target_text}</td>
                <td className="px-3 py-1.5 tabular-nums">{pair.score.toFixed(3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          disabled={current === 0}
          onClick={() => setPage(current - 1)}
          className="rounded-md border border-slate-300 px-3 py-1 disabled:opacity-40 dark:border-slate-700"
        >
          Previous
        </button>
        <span className="text-slate-500">
          Page {current + 1} of {pageCount}
        </span>
        <button
          type="button"
          disabled={current >= pageCount - 1}
          onClick={() => setPage(current + 1)}
          className="rounded-md border border-slate-300 px-3 py-1 disabled:opacity-40 dark:border-slate-700"
        >
          Next
        </button>
      </div>
      <p className="text-xs text-slate-500">
        The score is a cosine distance, so lower is better. Gray rows are
        omissions, amber rows are the 10% worst matches.
      </p>
    </div>
  );
}

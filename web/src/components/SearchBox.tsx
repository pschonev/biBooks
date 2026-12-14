import { Search } from "lucide-react";
import { useId } from "react";
import type { CleanupEditor } from "../useCleanupEditor";
import { BUTTON_SMALL, ERROR_TEXT, FOCUS, INPUT, MUTED } from "./ui";

export function SearchBox({ editor }: { editor: CleanupEditor }) {
  const id = useId();
  const { search, query } = editor;
  const count = search.indices.length;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="sr-only">
        Find lines
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-40 flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
            aria-hidden="true"
          />
          <input
            id={id}
            type="search"
            value={query}
            onChange={(event) => editor.setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && count > 0) editor.selectMatches();
            }}
            placeholder="Find lines, for example Page 12"
            className={`${INPUT} pl-9`}
          />
        </div>
        <button
          type="button"
          disabled={count === 0}
          onClick={editor.selectMatches}
          className={BUTTON_SMALL}
        >
          Select all {count > 0 ? count.toLocaleString() : ""} matching
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <details className="text-xs">
          <summary className={`cursor-pointer ${MUTED} ${FOCUS}`}>Advanced</summary>
          <label className="mt-1 flex items-center gap-2">
            <input
              type="checkbox"
              checked={editor.usePattern}
              onChange={(event) => editor.setUsePattern(event.target.checked)}
              className="h-4 w-4 rounded"
            />
            Use pattern (advanced)
          </label>
        </details>
        {search.error !== null ? (
          <span role="alert" className={ERROR_TEXT}>
            {search.error}
          </span>
        ) : (
          query !== "" && (
            <span aria-live="polite" className={MUTED}>
              {count.toLocaleString()} {count === 1 ? "line matches" : "lines match"}
            </span>
          )
        )}
      </div>
    </div>
  );
}

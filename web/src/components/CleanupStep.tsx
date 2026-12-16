import { TriangleAlert } from "lucide-react";
import { type Dispatch, useState } from "react";
import type { AppAction, AppState, SideKey } from "../state/app";
import { useMediaQuery, WIDE_QUERY } from "../useMediaQuery";
import { SideEditor } from "./SideEditor";
import { CARD, FOCUS } from "./ui";

interface CleanupStepProps {
  state: AppState;
  dispatch: Dispatch<AppAction>;
}

const TITLES: Record<SideKey, string> = {
  source: "Book you are reading",
  target: "Translation",
};
const KEYS: readonly SideKey[] = ["source", "target"];

function tabClass(selected: boolean): string {
  const base = `flex-1 rounded-md px-3 py-2 text-sm font-medium ${FOCUS}`;
  return selected
    ? `${base} border border-slate-500 bg-white shadow-sm dark:border-slate-400 dark:bg-slate-800`
    : `${base} border border-transparent text-slate-600 dark:text-slate-400`;
}

export function CleanupStep({ state, dispatch }: CleanupStepProps) {
  const wide = useMediaQuery(WIDE_QUERY);
  const [tab, setTab] = useState<SideKey>("source");
  const [lastSide, setLastSide] = useState<SideKey>("source");
  const matched = state.alignment !== null;
  const activeSide = wide ? lastSide : tab;
  const sourceChapters = state.source.history.present.chapter_starts.length;
  const targetChapters = state.target.history.present.chapter_starts.length;
  const mismatch =
    sourceChapters !== targetChapters && sourceChapters + targetChapters > 0;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Clean up your texts</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Remove anything that is not part of the story, such as page numbers,
          notes or publisher text. You can skip this step if the texts look fine.
        </p>
      </div>
      {mismatch && (
        <p role="status" className={`${CARD} flex gap-3 text-sm`}>
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-warn" aria-hidden="true" />
          <span>
            Book: {sourceChapters.toLocaleString()}{" "}
            {sourceChapters === 1 ? "chapter" : "chapters"}, translation:{" "}
            {targetChapters.toLocaleString()}. Mark the same chapters on both
            sides, using “Start chapter here” where a side has no title line, so
            they are matched chapter by chapter and get translated titles.
          </span>
        </p>
      )}
      {wide ? (
        <div className="grid grid-cols-2 gap-4">
          {KEYS.map((key) => (
            <SideEditor
              key={key}
              sideKey={key}
              title={TITLES[key]}
              data={state[key]}
              matched={matched}
              shortcutsActive={activeSide === key}
              onActivate={() => setLastSide(key)}
              dispatch={dispatch}
            />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <div
            role="tablist"
            aria-label="Which text to clean up"
            className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900"
          >
            {KEYS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={tabClass(tab === key)}
              >
                {TITLES[key]}
              </button>
            ))}
          </div>
          <SideEditor
            key={tab}
            sideKey={tab}
            title={TITLES[tab]}
            data={state[tab]}
            matched={matched}
            shortcutsActive
            onActivate={() => setLastSide(tab)}
            dispatch={dispatch}
          />
        </div>
      )}
    </div>
  );
}

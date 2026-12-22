import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { type Spot, describeSpot } from "../state/spots";
import { BUTTON_SMALL, CARD, FOCUS, MUTED } from "./ui";

interface SpotsPanelProps {
  spots: readonly Spot[];
  defaultCollapsed: boolean;
  activeSpot: Spot | null;
  onlySpots: boolean;
  onOnlySpots: (value: boolean) => void;
  onGo: (spotIndex: number) => void;
  onStep: (delta: 1 | -1) => void;
}

export function SpotsPanel({
  spots,
  defaultCollapsed,
  activeSpot,
  onlySpots,
  onOnlySpots,
  onGo,
  onStep,
}: SpotsPanelProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  return (
    <section aria-labelledby="spots-title" className={`${CARD} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="spots-title" className="font-semibold">
          Spots to check{" "}
          <span className={`font-normal ${MUTED}`}>({spots.length.toLocaleString()})</span>
        </h2>
        {collapsed && (
          <button
            type="button"
            aria-expanded={false}
            onClick={() => setCollapsed(false)}
            className={BUTTON_SMALL}
          >
            Show
          </button>
        )}
        {!collapsed && (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={spots.length === 0}
              onClick={() => onStep(-1)}
              className={BUTTON_SMALL}
            >
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              Previous spot
            </button>
            <button
              type="button"
              disabled={spots.length === 0}
              onClick={() => onStep(1)}
              className={BUTTON_SMALL}
            >
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              Next spot
            </button>
          </div>
        )}
      </div>
      {collapsed ? null : spots.length === 0 ? (
        <p className={`text-sm ${MUTED}`}>Nothing looks suspicious.</p>
      ) : (
        <ul className="max-h-40 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-800">
          {spots.map((spot, index) => (
            <li key={`${spot.kind}-${spot.first}`}>
              <button
                type="button"
                aria-current={spot === activeSpot ? "true" : undefined}
                onClick={() => onGo(index)}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-900 ${FOCUS} ${spot === activeSpot ? "bg-indigo-100 font-medium" : ""}`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${spot.kind === "unmatched" ? "bg-slate-500" : "bg-signal-warn"}`}
                />
                {describeSpot(spot)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!collapsed && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={onlySpots}
            onChange={(event) => onOnlySpots(event.target.checked)}
            className={`h-4 w-4 rounded ${FOCUS}`}
          />
          Show only spots to check
        </label>
      )}
    </section>
  );
}

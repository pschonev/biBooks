import { Check } from "lucide-react";
import {
  type AppState,
  STEP_ORDER,
  type StepId,
  stepBlocker,
} from "../state/app";
import { FOCUS } from "./ui";

export const STEP_LABELS: Record<StepId, string> = {
  texts: "Texts",
  cleanup: "Clean up",
  align: "Align",
  review: "Review",
  details: "Book details",
  download: "Download",
};

interface StepperProps {
  state: AppState;
  onGoto: (step: StepId) => void;
}

export function canGoto(state: AppState, target: StepId): boolean {
  if (target === state.step) return true;
  if (state.align.status === "running") return false;
  const targetIndex = STEP_ORDER.indexOf(target);
  if (targetIndex <= STEP_ORDER.indexOf(state.step)) return true;
  if (targetIndex > STEP_ORDER.indexOf("align") && state.alignment === null) {
    return false;
  }
  return STEP_ORDER.slice(0, targetIndex).every(
    (step) => stepBlocker(state, step) === null,
  );
}

function circleClass(current: boolean, done: boolean, enabled: boolean): string {
  if (current) return "bg-indigo-600 text-white";
  if (done) return "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200";
  return enabled
    ? "border border-slate-400 text-slate-700 dark:text-slate-300"
    : "border border-slate-300 text-slate-500 dark:border-slate-700 dark:text-slate-500";
}

export function Stepper({ state, onGoto }: StepperProps) {
  const currentIndex = STEP_ORDER.indexOf(state.step);
  return (
    <nav aria-label="Progress">
      <p className="mb-2 text-sm text-slate-600 sm:hidden dark:text-slate-400">
        Step {currentIndex + 1} of {STEP_ORDER.length}: {STEP_LABELS[state.step]}
      </p>
      <ol className="flex items-center gap-1 sm:gap-2">
        {STEP_ORDER.map((step, index) => {
          const current = step === state.step;
          const done = index < currentIndex;
          const enabled = canGoto(state, step);
          return (
            <li key={step} className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
              <button
                type="button"
                disabled={!enabled}
                aria-current={current ? "step" : undefined}
                aria-label={`Step ${index + 1}: ${STEP_LABELS[step]}${enabled ? "" : " (not available yet)"}`}
                onClick={() => onGoto(step)}
                className={`flex min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-sm disabled:cursor-not-allowed ${FOCUS}`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${circleClass(current, done, enabled)}`}
                >
                  {done ? <Check className="h-4 w-4" aria-hidden="true" /> : index + 1}
                </span>
                <span
                  className={`hidden truncate lg:inline ${current ? "font-semibold" : enabled ? "" : "text-slate-500"}`}
                >
                  {STEP_LABELS[step]}
                </span>
              </button>
              {index < STEP_ORDER.length - 1 && (
                <span
                  aria-hidden="true"
                  className="h-px min-w-2 flex-1 bg-slate-300 dark:bg-slate-700"
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

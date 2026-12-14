import { Play, Square } from "lucide-react";
import type { Dispatch } from "react";
import type { Engine } from "../engine/useEngine";
import {
  type AppAction,
  type AppState,
  hasManualEdits,
  sideSentences,
} from "../state/app";
import {
  README_INSTALL_URL,
  basisText,
  commandLineSeconds,
  effectiveDevice,
  estimateSeconds,
  formatDuration,
  showsCommandLineHint,
} from "../state/estimate";
import { REMATCH_WARNING } from "../state/messages";
import type { Jobs } from "../useJobs";
import { AlignProgress } from "./AlignProgress";
import { EnginePanel } from "./EnginePanel";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT, INPUT, LINK, MUTED } from "./ui";

interface AlignStepProps {
  state: AppState;
  dispatch: Dispatch<AppAction>;
  engine: Engine;
  jobs: Jobs;
}

function EstimateNote({ state, engine, jobs }: Pick<AlignStepProps, "state" | "engine" | "jobs">) {
  const passages = jobs.overlap?.count;
  if (passages === undefined) {
    return <p className={`text-sm ${MUTED}`}>Working out how long this will take…</p>;
  }
  const estimate = estimateSeconds(
    passages,
    state.speed,
    state.device,
    engine.status?.threads ?? 1,
    state.achieved,
  );
  return (
    <div className="space-y-1">
      <p className="text-sm">
        Estimated time: <strong>{formatDuration(estimate.seconds)}</strong>
        <span className={MUTED}>{basisText(estimate.basis)}</span>
      </p>
      {showsCommandLineHint(estimate) && (
        <p className={`text-sm ${MUTED}`}>
          This would take {formatDuration(commandLineSeconds(passages))} with the
          free desktop command-line version.{" "}
          <a href={README_INSTALL_URL} target="_blank" rel="noreferrer" className={LINK}>
            How to install it
          </a>
        </p>
      )}
    </div>
  );
}

function Options({ state, dispatch }: Pick<AlignStepProps, "state" | "dispatch">) {
  return (
    <details className="text-sm">
      <summary className={`cursor-pointer ${MUTED}`}>Advanced</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="font-medium">Largest group of sentences to match (2 to 8)</span>
          <input
            type="number"
            min={2}
            max={8}
            value={state.settings.max_alignment_size}
            onChange={(event) =>
              dispatch({ type: "setMaxSize", value: Number(event.target.value) })
            }
            className={`${INPUT} mt-1`}
          />
          <span className={`mt-1 block text-xs ${MUTED}`}>
            Smaller is much faster. Larger copes better with translations that
            merge or split sentences.
          </span>
        </label>
        <label className="block text-sm">
          <span className="font-medium">Run the language model on</span>
          <select
            value={state.device}
            onChange={(event) => {
              const value = event.target.value;
              if (value === "auto" || value === "webgpu" || value === "wasm") {
                dispatch({ type: "setDevice", device: value });
              }
            }}
            className={`${INPUT} mt-1`}
          >
            <option value="auto">Automatic</option>
            <option value="wasm">Processor (WebAssembly)</option>
            <option value="webgpu">Graphics card (WebGPU)</option>
          </select>
        </label>
      </div>
    </details>
  );
}

export function AlignStep({ state, dispatch, engine, jobs }: AlignStepProps) {
  const running = state.align.status === "running";
  const matched = state.alignment !== null;
  const sourceCount = sideSentences(state.source).length;
  const targetCount = sideSentences(state.target).length;
  const device = effectiveDevice(state.device, state.speed);

  const start = () => {
    if (hasManualEdits(state.alignment) && !window.confirm(REMATCH_WARNING)) return;
    jobs.startAlign();
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Match the sentences</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          biBooks now compares the two texts to find which sentences belong
          together. {sourceCount.toLocaleString()} sentences in the book you are
          reading, {targetCount.toLocaleString()} in the translation.
        </p>
      </div>

      <EnginePanel
        engine={engine}
        jobs={jobs}
        speed={state.speed}
        device={state.device}
        achieved={state.achieved}
        expanded={!running}
      />

      <section className={`${CARD} space-y-4`}>
        {!running && <EstimateNote state={state} engine={engine} jobs={jobs} />}
        {!running && <Options state={state} dispatch={dispatch} />}
        {running ? (
          <>
            <AlignProgress
              progress={engine.progress}
              elapsedSeconds={jobs.elapsedSeconds}
              finished={false}
            />
            <p className={`text-xs ${MUTED}`}>
              Running on the {device === "wasm" ? "processor" : "graphics card"}. Keep
              this page open until it is done.
            </p>
            <button type="button" onClick={jobs.cancel} className={BUTTON_SECONDARY}>
              <Square className="h-4 w-4" aria-hidden="true" />
              Cancel
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={!engine.ready || jobs.job !== "idle"}
              onClick={start}
              className={matched ? BUTTON_SECONDARY : BUTTON_PRIMARY}
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              {matched ? "Match again" : "Start matching"}
            </button>
            {matched && (
              <p className={`text-xs ${MUTED}`}>
                The texts are already matched. Matching again replaces the result,
                including corrections you made by hand.
              </p>
            )}
          </>
        )}
        {state.align.error !== null && (
          <p role="alert" className={ERROR_TEXT}>
            {state.align.error}
          </p>
        )}
      </section>
    </div>
  );
}

import { Download, Play, Square } from "lucide-react";
import type { Dispatch } from "react";
import type { Pair } from "../engine/protocol";
import type { Engine } from "../engine/useEngine";
import { type AppAction, type AppState, sideSentences } from "../state/app";
import {
  README_INSTALL_URL,
  commandLineSeconds,
  effectiveDevice,
  estimateSeconds,
  formatDuration,
  showsCommandLineHint,
} from "../state/estimate";
import type { Jobs } from "../useJobs";
import { AlignProgress } from "./AlignProgress";
import { EnginePanel } from "./EnginePanel";
import { PairsTable } from "./PairsTable";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT, INPUT, LINK, MUTED } from "./ui";

interface AlignStepProps {
  state: AppState;
  dispatch: Dispatch<AppAction>;
  engine: Engine;
  jobs: Jobs;
  onDownloadEpub: (pairs: Pair[]) => void;
  onDownloadAlignment: (pairs: Pair[]) => void;
  downloadError: string | null;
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
  );
  return (
    <div className="space-y-1">
      <p className="text-sm">
        Estimated time: <strong>{formatDuration(estimate.seconds)}</strong>
        <span className={MUTED}>
          {estimate.measured ? " (based on your speed test)" : " (a rough guess)"}
        </span>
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

export function AlignStep({
  state,
  dispatch,
  engine,
  jobs,
  onDownloadEpub,
  onDownloadAlignment,
  downloadError,
}: AlignStepProps) {
  const running = state.align.status === "running";
  const pairs = state.align.pairs;
  const sourceCount = sideSentences(state.source).length;
  const targetCount = sideSentences(state.target).length;
  const device = effectiveDevice(state.device, state.speed);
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
          <button
            type="button"
            disabled={!engine.ready || jobs.job !== "idle"}
            onClick={jobs.startAlign}
            className={BUTTON_PRIMARY}
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            {pairs === null ? "Start matching" : "Match again"}
          </button>
        )}
        {state.align.error !== null && (
          <p role="alert" className={ERROR_TEXT}>
            {state.align.error}
          </p>
        )}
      </section>

      {pairs !== null && (
        <section className="space-y-4" aria-labelledby="result-title">
          <AlignProgress progress={engine.progress} elapsedSeconds={jobs.elapsedSeconds} finished />
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="result-title" className="font-medium">
              {pairs.length.toLocaleString()} matched pairs
            </h2>
            <button type="button" onClick={() => onDownloadEpub(pairs)} className={BUTTON_SECONDARY}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Download e-book (.epub)
            </button>
            <button type="button" onClick={() => onDownloadAlignment(pairs)} className={BUTTON_SECONDARY}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Download matches (.json)
            </button>
          </div>
          {downloadError !== null && (
            <p role="alert" className={ERROR_TEXT}>
              {downloadError}
            </p>
          )}
          <PairsTable pairs={pairs} />
        </section>
      )}
    </div>
  );
}

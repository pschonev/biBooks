import { useEffect, useReducer, useState } from "react";
import { AlignStep } from "./components/AlignStep";
import { BootScreen } from "./components/BootScreen";
import { CleanupStep } from "./components/CleanupStep";
import { EnginePanel } from "./components/EnginePanel";
import { Footer } from "./components/Footer";
import { Stepper } from "./components/Stepper";
import { TextsStep } from "./components/TextsStep";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, MUTED } from "./components/ui";
import { downloadBytes } from "./download";
import type { Pair } from "./engine/protocol";
import { errorMessage, useEngine } from "./engine/useEngine";
import {
  STEP_ORDER,
  appReducer,
  createInitialState,
  stepBlocker,
  suggestMetadata,
} from "./state/app";
import { friendlyError } from "./state/errors";
import { useJobs } from "./useJobs";
import { useReader } from "./useReader";

const EPUB_MIME_TYPE = "application/epub+zip";
const JSON_MIME_TYPE = "application/json";
const UNTITLED = "Untitled";
const UNKNOWN_AUTHOR = "Unknown";

export default function App() {
  const engine = useEngine();
  const [state, dispatch] = useReducer(
    appReducer,
    navigator.language,
    createInitialState,
  );
  const [downloadError, setDownloadError] = useState<string | null>(null);
  useReader(engine, "source", state.source, dispatch);
  useReader(engine, "target", state.target, dispatch);
  const jobs = useJobs(engine, state, dispatch, state.step === "align");

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [state.step]);

  if (!engine.hasBooted || engine.client === null) {
    return (
      <>
        <BootScreen
          progress={engine.progress}
          error={engine.error}
          onRetry={engine.restart}
        />
        <Footer />
      </>
    );
  }
  const client = engine.client;
  const suggestion = suggestMetadata(state.source);
  const title = suggestion.title.trim() || UNTITLED;

  const downloadEpub = async (pairs: Pair[]) => {
    setDownloadError(null);
    try {
      const bytes = await client.call({
        method: "buildEpub",
        pairs,
        sourceSentences: state.source.history.present.sentences,
        request: {
          title,
          author: suggestion.author.trim() || UNKNOWN_AUTHOR,
          source_language: state.source.language,
          target_language: state.target.language,
          chapter_regex: state.settings.chapter_regex,
          layout: state.settings.layout,
          chapter_starts: state.source.history.present.chapter_starts,
        },
      });
      downloadBytes(bytes, `${title}.epub`, EPUB_MIME_TYPE);
    } catch (err) {
      setDownloadError(friendlyError(errorMessage(err)));
    }
  };

  const downloadAlignment = async (pairs: Pair[]) => {
    setDownloadError(null);
    try {
      const bytes = await client.call({ method: "alignmentJson", pairs });
      downloadBytes(bytes, `${title}.align.json`, JSON_MIME_TYPE);
    } catch (err) {
      setDownloadError(friendlyError(errorMessage(err)));
    }
  };

  const index = STEP_ORDER.indexOf(state.step);
  const previous = index > 0 ? STEP_ORDER[index - 1] : null;
  const next = STEP_ORDER[index + 1];
  const blocker = stepBlocker(state, state.step);

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-4 py-5 sm:px-6">
      <header className="mb-6 space-y-4">
        <p className="text-xl font-semibold tracking-tight">biBooks</p>
        <Stepper
          state={state}
          onGoto={(step) => dispatch({ type: "goto", step })}
        />
      </header>
      <main className="flex-1 space-y-6">
        {state.step === "texts" && <TextsStep state={state} dispatch={dispatch} />}
        {state.step === "cleanup" && (
          <CleanupStep state={state} dispatch={dispatch} />
        )}
        {state.step === "align" && (
          <AlignStep
            state={state}
            dispatch={dispatch}
            engine={engine}
            jobs={jobs}
            onDownloadEpub={(pairs) => void downloadEpub(pairs)}
            onDownloadAlignment={(pairs) => void downloadAlignment(pairs)}
            downloadError={downloadError}
          />
        )}
        {state.step !== "align" && (
          <EnginePanel
            engine={engine}
            jobs={jobs}
            speed={state.speed}
            device={state.device}
            expanded={false}
          />
        )}
        <nav
          aria-label="Previous and next step"
          className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800"
        >
          <button
            type="button"
            disabled={previous === null || jobs.job === "align"}
            onClick={() =>
              previous !== null && dispatch({ type: "goto", step: previous })
            }
            className={BUTTON_SECONDARY}
          >
            Back
          </button>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {blocker !== null && (
              <p id="next-reason" className={`text-sm ${MUTED}`}>
                {blocker}
              </p>
            )}
            <button
              type="button"
              disabled={blocker !== null}
              aria-describedby={blocker !== null ? "next-reason" : undefined}
              onClick={() => dispatch({ type: "goto", step: next })}
              className={BUTTON_PRIMARY}
            >
              Next
            </button>
          </div>
        </nav>
      </main>
      <Footer />
    </div>
  );
}

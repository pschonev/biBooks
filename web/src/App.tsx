import { useEffect, useReducer } from "react";
import { AlignStep } from "./components/AlignStep";
import { BootScreen } from "./components/BootScreen";
import { LogoMark } from "./components/Logo";
import { CleanupStep } from "./components/CleanupStep";
import { DetailsStep } from "./components/DetailsStep";
import { DownloadStep } from "./components/DownloadStep";
import { EnginePanel } from "./components/EnginePanel";
import { Footer } from "./components/Footer";
import { ResumeBanner } from "./components/ResumeBanner";
import { ReviewStep } from "./components/ReviewStep";
import { Screen } from "./components/Screen";
import { Stepper } from "./components/Stepper";
import { TextsStep } from "./components/TextsStep";
import { ThemeToggle } from "./components/ThemeToggle";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, MUTED } from "./components/ui";
import { useEngine } from "./engine/useEngine";
import {
  STEP_ORDER,
  appReducer,
  createInitialState,
  stepBlocker,
} from "./state/app";
import { useAutosave } from "./useAutosave";
import { useFileJobs } from "./useFileJobs";
import { useJobs } from "./useJobs";
import { useLanguageDetection } from "./useLanguageDetection";
import { useReader } from "./useReader";

export default function App() {
  const engine = useEngine();
  const [state, dispatch] = useReducer(
    appReducer,
    navigator.language,
    createInitialState,
  );
  useReader(engine, "source", state.source, dispatch);
  useReader(engine, "target", state.target, dispatch);
  useLanguageDetection("source", state.source, dispatch);
  useLanguageDetection("target", state.target, dispatch);
  const jobs = useJobs(engine, state, dispatch, state.step === "align");
  const files = useFileJobs(engine, state, dispatch);
  const autosave = useAutosave(state, dispatch);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [state.step]);

  if (!engine.hasBooted || engine.client === null) {
    return (
      <Screen>
        <BootScreen
          progress={engine.progress}
          error={engine.error}
          onRetry={engine.restart}
        />
        <Footer />
      </Screen>
    );
  }

  const index = STEP_ORDER.indexOf(state.step);
  const previous = index > 0 ? STEP_ORDER[index - 1] : null;
  const next = index < STEP_ORDER.length - 1 ? STEP_ORDER[index + 1] : null;
  const blocker = stepBlocker(state, state.step);
  const showEngine = state.step === "texts" || state.step === "cleanup";
  const alignment = state.alignment;

  const startNewBook = () => {
    autosave.forget();
    dispatch({ type: "reset", browserLanguage: navigator.language });
  };

  return (
    <Screen wide={state.step === "details"}>
      <header className="mb-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <LogoMark className="h-[1.35em] w-auto" />
            biBooks
          </p>
          <ThemeToggle />
        </div>
        <Stepper
          state={state}
          onGoto={(step) => dispatch({ type: "goto", step })}
        />
      </header>
      <main className="flex-1 space-y-6">
        {autosave.offer !== null && (
          <ResumeBanner
            record={autosave.offer}
            onContinue={autosave.accept}
            onStartFresh={autosave.decline}
          />
        )}
        {state.step === "texts" && (
          <TextsStep state={state} dispatch={dispatch} files={files} />
        )}
        {state.step === "cleanup" && (
          <CleanupStep state={state} dispatch={dispatch} />
        )}
        {state.step === "align" && (
          <AlignStep state={state} dispatch={dispatch} engine={engine} jobs={jobs} />
        )}
        {state.step === "review" && alignment !== null && (
          <ReviewStep state={state} history={alignment} dispatch={dispatch} />
        )}
        {state.step === "details" && (
          <DetailsStep state={state} dispatch={dispatch} client={engine.client} />
        )}
        {state.step === "download" && (
          <DownloadStep
            state={state}
            files={files}
            progress={engine.progress}
            onNewBook={startNewBook}
          />
        )}
        {showEngine && (
          <EnginePanel
            engine={engine}
            jobs={jobs}
            speed={state.speed}
            device={state.device}
            achieved={state.achieved}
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
          {next !== null && (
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
          )}
        </nav>
      </main>
      <Footer />
    </Screen>
  );
}

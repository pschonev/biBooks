import { FolderOpen } from "lucide-react";
import { useRef } from "react";
import type { AppAction, AppState } from "../state/app";
import type { FileJobs } from "../useFileJobs";
import { ProgressBar } from "./ProgressBar";
import { SidePanel } from "./SidePanel";
import { BUTTON_SECONDARY, ERROR_TEXT, MUTED } from "./ui";

interface TextsStepProps {
  state: AppState;
  dispatch: (action: AppAction) => void;
  files: FileJobs;
}

export function TextsStep({ state, dispatch, files }: TextsStepProps) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Add your two texts</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          You need the same book in two languages. biBooks matches them
          sentence by sentence and makes one bilingual e-book.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <SidePanel
          sideKey="source"
          title="Book you are reading"
          hint="The language you are learning."
          languageLabel="Language of this book"
          side={state.source}
          dispatch={dispatch}
        />
        <SidePanel
          sideKey="target"
          title="Translation"
          hint="A translation in a language you know, to help you."
          languageLabel="Language of the translation"
          side={state.target}
          dispatch={dispatch}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          aria-label="Choose a saved project file"
          onChange={(event) => {
            const picked = event.target.files?.[0];
            event.target.value = "";
            if (picked !== undefined) files.openProject(picked);
          }}
        />
        <button
          type="button"
          disabled={files.busy !== null}
          onClick={() => picker.current?.click()}
          className={BUTTON_SECONDARY}
        >
          <FolderOpen className="h-4 w-4" aria-hidden="true" />
          Open a saved project (.bibooks.json)
        </button>
        <p className={`text-sm ${MUTED}`}>Carry on with a book you saved earlier.</p>
      </div>
      {files.busy !== null && (
        <div role="status">
          <ProgressBar label={files.busy} fraction={null} />
        </div>
      )}
      {files.error !== null && (
        <p role="alert" className={ERROR_TEXT}>
          {files.error}
        </p>
      )}
    </div>
  );
}

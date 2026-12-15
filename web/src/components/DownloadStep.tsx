import { Download, RotateCcw, Save, TriangleAlert } from "lucide-react";
import type { Progress } from "../engine/protocol";
import { findLanguage } from "../languages";
import type { AppState } from "../state/app";
import { NEW_BOOK_WARNING } from "../state/messages";
import { toProjectFile } from "../state/projectFile";
import { STRESS_BUSY_LABEL, stressBusyView } from "../state/stress";
import type { FileJobs } from "../useFileJobs";
import { ProgressBar } from "./ProgressBar";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT, LINK, MUTED } from "./ui";

interface DownloadStepProps {
  state: AppState;
  files: FileJobs;
  progress: Progress;
  onNewBook: () => void;
}

const DICTIONARY_URL = "https://github.com/nyg/wiktionary-to-kindle";
const ICON = "h-4 w-4";

export function DownloadStep({ state, files, progress, onNewBook }: DownloadStepProps) {
  const { metadata } = toProjectFile(state);
  const sourceLanguage = findLanguage(metadata.source_language)?.name ?? "your language";
  const busy = files.busy !== null;
  const view =
    files.busy === STRESS_BUSY_LABEL
      ? stressBusyView(progress)
      : { label: files.busy ?? "", fraction: null, note: "" };
  const newBook = () => {
    if (window.confirm(NEW_BOOK_WARNING)) onNewBook();
  };
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Download your book</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Your bilingual e-book is ready: <strong className="break-words">{metadata.title}</strong>.
        </p>
      </div>

      <section aria-label="Download" className={`${CARD} space-y-4`}>
        <button type="button" disabled={busy} onClick={files.buildEpub} className={BUTTON_PRIMARY}>
          <Download className={ICON} aria-hidden="true" />
          Download e-book (.epub)
        </button>
        {files.busy !== null && (
          <div role="status">
            <ProgressBar label={view.label} fraction={view.fraction} note={view.note} />
          </div>
        )}
        {files.error !== null && (
          <p role="alert" className={ERROR_TEXT}>
            {files.error}
          </p>
        )}
        {files.stressError !== null && (
          <div role="alert" className="space-y-2">
            <p className={ERROR_TEXT}>{files.stressError}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={files.buildEpub} className={BUTTON_SECONDARY}>
                Try again
              </button>
              <button
                type="button"
                onClick={files.buildEpubWithoutStress}
                className={BUTTON_SECONDARY}
              >
                Build without stress marks
              </button>
            </div>
          </div>
        )}
        <div className="space-y-1 border-t border-slate-200 pt-4 dark:border-slate-800">
          <button type="button" disabled={busy} onClick={files.saveProject} className={BUTTON_SECONDARY}>
            <Save className={ICON} aria-hidden="true" />
            Save project to continue later (.bibooks.json)
          </button>
          <p className={`text-xs ${MUTED}`}>
            Keeps your texts, clean-up and corrections in one file. Open it on the
            first page to carry on.
          </p>
        </div>
        <details className="text-sm">
          <summary className={`cursor-pointer ${MUTED}`}>Advanced</summary>
          <div className="mt-3 space-y-1">
            <button type="button" disabled={busy} onClick={files.downloadMatches} className={BUTTON_SECONDARY}>
              <Download className={ICON} aria-hidden="true" />
              Download matches (.json)
            </button>
            <p className={`text-xs ${MUTED}`}>
              The matched pairs as plain data, for other tools.
            </p>
          </div>
        </details>
      </section>

      <section aria-label="Tips" className={`${CARD} space-y-3 text-sm`}>
        <h2 className="font-semibold">Reading it on your device</h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Kindle: send the file to your Kindle e-mail address with Amazon&apos;s
            Send to Kindle, or copy it over USB.
          </li>
          <li>Kobo: connect the e-reader with USB and copy the file into its folder.</li>
        </ul>
      </section>

      <section aria-label="Dictionary" className={`${CARD} flex gap-3 text-sm`}>
        <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-warn" aria-hidden="true" />
        <div className="space-y-1">
          <h2 className="font-semibold">Tap-to-define needs a dictionary</h2>
          <p>
            Kindle has no free dictionaries for most language pairs. Build one for{" "}
            {sourceLanguage} with{" "}
            <a href={DICTIONARY_URL} target="_blank" rel="noreferrer" className={LINK}>
              wiktionary-to-kindle
            </a>{" "}
            (free, open source).
          </p>
        </div>
      </section>

      <section aria-label="Start over" className={`${CARD} space-y-2`}>
        <button type="button" disabled={busy} onClick={newBook} className={BUTTON_SECONDARY}>
          <RotateCcw className={ICON} aria-hidden="true" />
          Start a new book
        </button>
      </section>
    </div>
  );
}

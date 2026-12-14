import { Download, RotateCcw, Save } from "lucide-react";
import type { AppState } from "../state/app";
import { README_INSTALL_URL } from "../state/estimate";
import { NEW_BOOK_WARNING } from "../state/messages";
import { toProjectFile } from "../state/projectFile";
import type { FileJobs } from "../useFileJobs";
import { ProgressBar } from "./ProgressBar";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, CARD, ERROR_TEXT, LINK, MUTED } from "./ui";

interface DownloadStepProps {
  state: AppState;
  files: FileJobs;
  onNewBook: () => void;
}

const DICTIONARY_URL = "https://github.com/nyg/wiktionary-to-kindle";
const CLI_COMMAND = "bibooks build-project your-book.bibooks.json -o your-book.epub --stress";
const ICON = "h-4 w-4";

export function DownloadStep({ state, files, onNewBook }: DownloadStepProps) {
  const { metadata } = toProjectFile(state);
  const busy = files.busy !== null;
  const russian = metadata.source_language === "ru";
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
            <ProgressBar label={files.busy} fraction={null} />
          </div>
        )}
        {files.error !== null && (
          <p role="alert" className={ERROR_TEXT}>
            {files.error}
          </p>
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
          <li>
            Looking up words: dictionaries for Kindle can be made with{" "}
            <a href={DICTIONARY_URL} target="_blank" rel="noreferrer" className={LINK}>
              wiktionary-to-kindle
            </a>
            .
          </li>
          <li>
            {russian ? "Your book is Russian: " : "For Russian books: "}
            stress marks are only available in the free command-line version. Save your
            project, then run{" "}
            <code className="break-all rounded bg-slate-100 px-1 py-0.5 text-xs dark:bg-slate-800">
              {CLI_COMMAND}
            </code>
            .{" "}
            <a href={README_INSTALL_URL} target="_blank" rel="noreferrer" className={LINK}>
              How to install it
            </a>
          </li>
        </ul>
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

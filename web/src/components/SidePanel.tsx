import { ClipboardPaste, FileText, Upload } from "lucide-react";
import { type DragEvent, useId, useRef, useState } from "react";
import {
  type AppAction,
  type InputMode,
  type SideData,
  type SideKey,
  hasEdits,
  sideSentences,
} from "../state/app";
import { checkFileName, makeInput } from "../state/files";
import { languageNote } from "../state/language";
import { LanguagePicker } from "./LanguagePicker";
import { BUTTON_SECONDARY, CARD, ERROR_TEXT, FOCUS, INPUT, LINK, MUTED } from "./ui";

interface SidePanelProps {
  sideKey: SideKey;
  title: string;
  hint: string;
  languageLabel: string;
  side: SideData;
  dispatch: (action: AppAction) => void;
}

const EDITS_WARNING =
  "You have already made changes to this text in the clean-up step. Reading it again will discard them. Continue?";

function modeClass(selected: boolean): string {
  const base = `flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${FOCUS}`;
  return selected
    ? `${base} border border-slate-500 bg-white shadow-sm dark:border-slate-400 dark:bg-slate-800`
    : `${base} border border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100`;
}

function CleaningNote({
  side,
  onToggle,
}: {
  side: SideData;
  onToggle: (value: boolean) => void;
}) {
  if (!side.autoClean) {
    return (
      <p className={MUTED}>
        Nothing was removed.{" "}
        <button type="button" onClick={() => onToggle(true)} className={`${LINK} font-medium`}>
          Remove license text and table of contents
        </button>
      </p>
    );
  }
  if (side.removedSentences === 0) return null;
  return (
    <p className={MUTED}>
      Removed {side.removedSentences.toLocaleString()} lines of license text and table
      of contents.{" "}
      <button type="button" onClick={() => onToggle(false)} className={`${LINK} font-medium`}>
        Keep everything
      </button>
    </p>
  );
}

function Summary({
  side,
  onToggleCleaning,
}: {
  side: SideData;
  onToggleCleaning: (value: boolean) => void;
}) {
  if (side.status === "reading") {
    return <p className={`text-sm ${MUTED}`}>Reading your text…</p>;
  }
  if (side.status !== "ready") return null;
  const lines = sideSentences(side).length;
  const chapters = side.history.present.chapter_starts.length;
  const { metadata } = side;
  const heading = [metadata?.title, metadata?.author].filter(Boolean).join(" by ");
  return (
    <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-900">
      {heading !== "" && <p className="font-medium">{heading}</p>}
      <p className={MUTED}>
        {lines.toLocaleString()} sentences
        {chapters > 0 &&
          `, ${chapters.toLocaleString()} ${chapters === 1 ? "chapter" : "chapters"} found`}
      </p>
      <CleaningNote side={side} onToggle={onToggleCleaning} />
    </div>
  );
}

export function SidePanel({
  sideKey,
  title,
  hint,
  languageLabel,
  side,
  dispatch,
}: SidePanelProps) {
  const fileId = useId();
  const pasteId = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const setMode = (mode: InputMode) =>
    dispatch({ type: "setMode", side: sideKey, mode });

  const acceptFile = async (file: File) => {
    const problem = checkFileName(file.name);
    if (problem !== null) {
      dispatch({ type: "setFile", side: sideKey, input: null });
      dispatch({ type: "readFail", side: sideKey, error: problem });
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    dispatch({ type: "setFile", side: sideKey, input: makeInput(file.name, bytes) });
  };

  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file !== undefined) void acceptFile(file);
  };

  const toggleAutoClean = (value: boolean) => {
    if (hasEdits(side) && !window.confirm(EDITS_WARNING)) return;
    dispatch({ type: "setAutoClean", side: sideKey, value });
  };

  const changeLanguage = (language: string) => {
    if (hasEdits(side) && language !== side.language && !window.confirm(EDITS_WARNING)) {
      return;
    }
    dispatch({ type: "setLanguage", side: sideKey, language });
  };

  return (
    <section aria-labelledby={`${fileId}-title`} className={`${CARD} space-y-4`}>
      <div>
        <h2 id={`${fileId}-title`} className="text-lg font-semibold">
          {title}
        </h2>
        <p className={`text-sm ${MUTED}`}>{hint}</p>
      </div>

      <div
        role="group"
        aria-label={`How to add the ${title.toLowerCase()}`}
        className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900"
      >
        <button
          type="button"
          aria-pressed={side.mode === "file"}
          onClick={() => setMode("file")}
          className={modeClass(side.mode === "file")}
        >
          Upload a file
        </button>
        <button
          type="button"
          aria-pressed={side.mode === "paste"}
          onClick={() => setMode("paste")}
          className={modeClass(side.mode === "paste")}
        >
          Paste text
        </button>
      </div>

      {side.mode === "file" ? (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-6 text-center ${dragging ? "border-indigo-600 bg-indigo-50" : "border-slate-300 dark:border-slate-700"}`}
        >
          {side.fileInput === null ? (
            <Upload className="h-8 w-8 text-slate-600 dark:text-slate-400" aria-hidden="true" />
          ) : (
            <FileText className="h-8 w-8 text-indigo-600" aria-hidden="true" />
          )}
          <p className="break-all text-sm">
            {side.fileInput?.name ??
              side.restoredName ??
              "Drag an EPUB or TXT file here"}
          </p>
          <input
            ref={picker}
            id={`${fileId}-file`}
            type="file"
            accept=".epub,.txt"
            className="sr-only"
            aria-label={`Choose a file for the ${title.toLowerCase()}`}
            onChange={(event) => {
              const picked = event.target.files?.[0];
              event.target.value = "";
              if (picked !== undefined) void acceptFile(picked);
            }}
          />
          <button
            type="button"
            onClick={() => picker.current?.click()}
            className={BUTTON_SECONDARY}
          >
            {side.fileInput === null ? "Choose a file" : "Choose a different file"}
          </button>
        </div>
      ) : (
        <div>
          <label htmlFor={pasteId} className="mb-1 flex items-center gap-2 text-sm font-medium">
            <ClipboardPaste className="h-4 w-4" aria-hidden="true" />
            Paste the text here
          </label>
          <textarea
            id={pasteId}
            rows={6}
            value={side.pasted}
            onChange={(event) =>
              dispatch({ type: "setPasted", side: sideKey, text: event.target.value })
            }
            placeholder="Paste the whole text of the book, or just a chapter."
            className={`${INPUT} resize-y`}
          />
        </div>
      )}

      {side.error !== null && (
        <p role="alert" className={ERROR_TEXT}>
          {side.error}
        </p>
      )}

      <LanguagePicker
        label={languageLabel}
        value={side.language}
        onChange={changeLanguage}
      />
      {languageNote(side.languageSource) !== null && (
        <p className={`-mt-2 text-xs ${MUTED}`}>{languageNote(side.languageSource)}</p>
      )}

      <div aria-live="polite">
        <Summary side={side} onToggleCleaning={toggleAutoClean} />
      </div>
    </section>
  );
}

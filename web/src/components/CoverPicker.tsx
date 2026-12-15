import { ImageOff, Upload } from "lucide-react";
import { type Dispatch, useId, useRef, useState } from "react";
import {
  type AppAction,
  type AppState,
} from "../state/app";
import {
  activeCoverOption,
  bookCover,
  bytesToBase64,
  checkCoverFile,
  coverDataUrl,
  coverMediaType,
  resolveCover,
} from "../state/details";
import { BUTTON_SECONDARY, ERROR_TEXT, FOCUS, MUTED } from "./ui";

interface CoverPickerProps {
  state: AppState;
  dispatch: Dispatch<AppAction>;
}

export function CoverPicker({ state, dispatch }: CoverPickerProps) {
  const groupName = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const cover = resolveCover(state.cover, state.source, state.target);
  const option = activeCoverOption(state.cover, state.source, state.target);
  const fromSource = bookCover(state.source) !== null;
  const fromTarget = bookCover(state.target) !== null;

  const upload = async (file: File) => {
    const issue = checkCoverFile(file);
    setProblem(issue);
    const mediaType = coverMediaType(file);
    if (issue !== null || mediaType === null) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    dispatch({
      type: "setCover",
      choice: { kind: "file", image: { mediaType, base64: bytesToBase64(bytes) } },
    });
  };

  const radio = (value: string, label: string, checked: boolean, onSelect: () => void) => (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="radio"
        name={groupName}
        value={value}
        checked={checked}
        onChange={onSelect}
        className={`h-4 w-4 ${FOCUS}`}
      />
      {label}
    </label>
  );

  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-sm font-medium">Cover</legend>
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex h-44 w-32 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-900">
          {cover === null ? (
            <ImageOff className="h-8 w-8 text-slate-600 dark:text-slate-400" aria-label="No cover" />
          ) : (
            <img
              src={coverDataUrl(cover)}
              alt="Cover preview"
              className="h-full w-full object-cover"
            />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          {fromSource &&
            radio("source", "Use the cover from the book you are reading", option === "source", () =>
              dispatch({ type: "setCover", choice: { kind: "book", side: "source" } }),
            )}
          {fromTarget &&
            radio("target", "Use the cover from the translation", option === "target", () =>
              dispatch({ type: "setCover", choice: { kind: "book", side: "target" } }),
            )}
          {radio("none", "No cover", option === "none", () =>
            dispatch({ type: "setCover", choice: { kind: "none" } }),
          )}
          <div className="space-y-1 pt-1">
            <input
              ref={picker}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="sr-only"
              aria-label="Choose a cover image"
              onChange={(event) => {
                const picked = event.target.files?.[0];
                event.target.value = "";
                if (picked !== undefined) void upload(picked);
              }}
            />
            <button type="button" onClick={() => picker.current?.click()} className={BUTTON_SECONDARY}>
              <Upload className="h-4 w-4" aria-hidden="true" />
              {option === "file" ? "Upload a different image" : "Upload an image"}
            </button>
            <p className={`text-xs ${MUTED}`}>JPEG, PNG, WebP or GIF, up to 5 MB.</p>
            {problem !== null && (
              <p role="alert" className={ERROR_TEXT}>
                {problem}
              </p>
            )}
          </div>
        </div>
      </div>
    </fieldset>
  );
}

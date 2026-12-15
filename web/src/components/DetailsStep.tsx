import { type Dispatch, type ReactNode, useId } from "react";
import type { AppAction, AppState } from "../state/app";
import { type DetailsEdits, resolveDetails } from "../state/details";
import { STRESS_LANGUAGE } from "../state/stress";
import { CoverPicker } from "./CoverPicker";
import { LanguagePicker } from "./LanguagePicker";
import { LayoutPicker } from "./LayoutPicker";
import { CARD, FOCUS, INPUT, LINK, MUTED } from "./ui";

interface DetailsStepProps {
  state: AppState;
  dispatch: Dispatch<AppAction>;
}

interface FieldProps {
  label: string;
  hint?: string;
  children: (id: string) => ReactNode;
}

function Field({ label, hint, children }: FieldProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      {children(id)}
      {hint !== undefined && <p className={`mt-1 text-xs ${MUTED}`}>{hint}</p>}
    </div>
  );
}

export function DetailsStep({ state, dispatch }: DetailsStepProps) {
  const details = resolveDetails(state.source, state.target, state.details);
  const chapters = state.source.history.present.chapter_starts.length;
  const set = (edits: DetailsEdits) => dispatch({ type: "setDetails", edits });
  const missingTitle = details.title.trim() === "";
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Book details</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          These appear in your e-book library. We filled in what we found in your
          files.
        </p>
      </div>

      <section aria-label="About the book" className={`${CARD} space-y-4`}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title (required)">
            {(id) => (
              <input
                id={id}
                type="text"
                value={details.title}
                required
                aria-invalid={missingTitle}
                onChange={(event) => set({ title: event.target.value })}
                className={INPUT}
              />
            )}
          </Field>
          <Field label="Author">
            {(id) => (
              <input
                id={id}
                type="text"
                value={details.author}
                onChange={(event) => set({ author: event.target.value })}
                className={INPUT}
              />
            )}
          </Field>
          <Field label="Year" hint="Year the book was first published (optional)">
            {(id) => (
              <input
                id={id}
                type="text"
                inputMode="numeric"
                value={details.year}
                onChange={(event) => set({ year: event.target.value })}
                className={INPUT}
              />
            )}
          </Field>
          <Field label="Publisher">
            {(id) => (
              <input
                id={id}
                type="text"
                value={details.publisher}
                onChange={(event) => set({ publisher: event.target.value })}
                className={INPUT}
              />
            )}
          </Field>
        </div>
        <Field label="Description">
          {(id) => (
            <textarea
              id={id}
              rows={3}
              value={details.description}
              onChange={(event) => set({ description: event.target.value })}
              className={`${INPUT} resize-y`}
            />
          )}
        </Field>
      </section>

      <section aria-label="Languages" className={`${CARD} grid gap-4 sm:grid-cols-2`}>
        <LanguagePicker
          label="Language of the book you are reading"
          value={details.sourceLanguage}
          onChange={(code) => set({ sourceLanguage: code })}
        />
        <LanguagePicker
          label="Language of the translation"
          value={details.targetLanguage}
          onChange={(code) => set({ targetLanguage: code })}
        />
      </section>

      <section aria-label="Layout and chapters" className={`${CARD} space-y-4`}>
        <LayoutPicker
          value={state.settings.layout}
          onChange={(layout) => dispatch({ type: "setLayout", layout })}
        />
        {details.sourceLanguage === STRESS_LANGUAGE && (
          <div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={state.settings.stress}
                onChange={(event) =>
                  dispatch({ type: "setStress", value: event.target.checked })
                }
                className="h-4 w-4 rounded"
              />
              Add stress marks to the Russian text
            </label>
            <p className={`ml-6 text-xs ${MUTED}`}>
              Downloads about 27 MB the first time. Marks are added when the book is
              built and don&apos;t change the matching.
            </p>
          </div>
        )}
        <p className="text-sm">
          <strong>
            {chapters.toLocaleString()} {chapters === 1 ? "chapter" : "chapters"}
          </strong>{" "}
          {chapters === 0
            ? "found, so the book will be one long chapter. "
            : "found in the book you are reading. "}
          <button
            type="button"
            onClick={() => dispatch({ type: "goto", step: "cleanup" })}
            className={`${LINK} ${FOCUS}`}
          >
            Change chapters in Clean up
          </button>
        </p>
      </section>

      <section aria-label="Cover" className={CARD}>
        <CoverPicker state={state} dispatch={dispatch} />
      </section>
    </div>
  );
}

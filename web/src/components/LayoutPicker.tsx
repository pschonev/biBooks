import { useId } from "react";
import type { Layout, TranslationOptions } from "../state/project";
import { FOCUS, INPUT, MUTED } from "./ui";

interface LayoutPickerProps {
  value: Layout;
  onChange: (layout: Layout) => void;
  translation: TranslationOptions;
  onTranslationChange: (options: TranslationOptions) => void;
}

const LINE = "h-1.5 rounded-full bg-slate-400 dark:bg-slate-500";
const ACCENT = "h-1.5 rounded-full bg-indigo-400";

function AlternatingPreview() {
  return (
    <div aria-hidden="true" className="w-24 space-y-1.5 rounded border border-slate-300 p-2 dark:border-slate-700">
      <div className={`${LINE} w-full`} />
      <div className={`${LINE} w-4/5`} />
      <div className={`${ACCENT} w-full`} />
      <div className={`${ACCENT} w-3/5`} />
      <div className={`${LINE} w-full`} />
      <div className={`${ACCENT} w-4/5`} />
    </div>
  );
}

function SideBySidePreview() {
  return (
    <div aria-hidden="true" className="grid w-24 grid-cols-2 gap-2 rounded border border-slate-300 p-2 dark:border-slate-700">
      <div className="space-y-1.5">
        <div className={`${LINE} w-full`} />
        <div className={`${LINE} w-4/5`} />
        <div className={`${LINE} w-full`} />
        <div className={`${LINE} w-3/5`} />
      </div>
      <div className="space-y-1.5">
        <div className={`${ACCENT} w-full`} />
        <div className={`${ACCENT} w-3/5`} />
        <div className={`${ACCENT} w-full`} />
        <div className={`${ACCENT} w-4/5`} />
      </div>
    </div>
  );
}

function FootnotesPreview() {
  return (
    <div aria-hidden="true" className="w-24 space-y-1.5 rounded border border-slate-300 p-2 dark:border-slate-700">
      <div className={LINE} />
      <div className="flex items-start gap-1">
        <div className={`${LINE} w-3/5`} />
        <div className={`${ACCENT} -mt-1 w-2`} />
      </div>
      <div className={LINE} />
      <div className="flex items-start gap-1">
        <div className={`${LINE} w-4/5`} />
        <div className={`${ACCENT} -mt-1 w-2`} />
      </div>
      <div className="rounded border border-indigo-400 p-1">
        <div className={`${ACCENT} w-4/5`} />
      </div>
    </div>
  );
}

const MARKERS = [
  ["numbered", "Numbered (T1, T2, …)"],
  ["asterisk", "Asterisk (*)"],
  ["diamond", "Diamond (◇)"],
  ["invisible", "Invisible (tap the passage)"],
  ["custom", "Custom"],
] as const;

function TranslationControls({
  translation,
  onTranslationChange,
}: Pick<LayoutPickerProps, "translation" | "onTranslationChange">) {
  const id = useId();
  return (
    <div className="mt-4 space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-0 flex-auto space-y-1 text-sm font-medium">
          <span>Translation marker</span>
          <select
            className={INPUT}
            data-testid="translation-marker"
            value={translation.marker}
            aria-describedby={id}
            onChange={(event) => onTranslationChange({
              ...translation,
              marker: event.target.value as TranslationOptions["marker"],
            })}
          >
            {MARKERS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        {translation.marker === "custom" && (
          <label className="block w-36 space-y-1 text-sm font-medium">
            <span>Custom marker</span>
            <input
              type="text"
              className={INPUT}
              data-testid="custom-marker"
              value={translation.custom}
              placeholder="e.g. §"
              aria-describedby={id}
              onChange={(event) => {
                const text = event.target.value.replace(/[\p{C}\p{Z}]/gu, " ");
                onTranslationChange({ ...translation, custom: Array.from(text).slice(0, 4).join("") });
              }}
            />
          </label>
        )}
      </div>
      <p id={id} className={`text-xs ${MUTED}`}>
        {translation.marker === "invisible"
          ? "Experimental: tap the original text to see its translation. This can interfere with page turns, highlighting or dictionary lookups. Translations without an original still get a number."
          : translation.marker === "custom"
            ? "Use up to four characters. Leave blank for numbered markers."
            : "Tap the marker after a passage or chapter title to see its translation."}
      </p>
      <p className={`text-xs ${MUTED}`}>
        Some readers show a pop-up. Others jump to the translation at the end
        of the chapter. Tap the link there to return.
      </p>
    </div>
  );
}

export function LayoutPicker({ value, onChange, translation, onTranslationChange }: LayoutPickerProps) {
  const name = useId();
  const options = [
    {
      layout: "alternating" as const,
      label: "Alternating",
      hint: "Each sentence, then its translation underneath. Works well on small screens.",
      preview: <AlternatingPreview />,
    },
    {
      layout: "side-by-side" as const,
      label: "Side by side",
      hint: "Two columns. Best on larger screens and tablets.",
      preview: <SideBySidePreview />,
    },
    {
      layout: "footnotes" as const,
      label: "Translation on tap",
      hint: "Read the original. Tap for a translation when you need it.",
      preview: <FootnotesPreview />,
    },
  ];
  return (
    <fieldset className="@container min-w-0">
      <legend className="mb-2 text-sm font-medium">Layout</legend>
      <div className="grid gap-2 @min-[27rem]:grid-cols-3">
        {options.map((option) => (
          <label
            key={option.layout}
            className={`grid cursor-pointer grid-cols-[auto_1fr_auto] content-start gap-x-2 gap-y-1 rounded-lg border p-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo-500 @min-[27rem]:grid-cols-[auto_1fr] @min-[27rem]:grid-rows-[2.5rem_5rem_auto] @min-[27rem]:gap-y-2 ${value === option.layout ? "border-indigo-600 bg-indigo-50 ring-1 ring-inset ring-indigo-600" : "border-slate-300 dark:border-slate-700"}`}
          >
            <input
              type="radio"
              data-testid={`layout-${option.layout}`}
              name={name}
              value={option.layout}
              checked={value === option.layout}
              onChange={() => onChange(option.layout)}
              className={`mt-1 h-4 w-4 shrink-0 ${FOCUS}`}
            />
            <span className="text-sm font-medium">{option.label}</span>
            <span className="row-span-2 hidden self-center @min-[18rem]:block @min-[27rem]:col-span-2 @min-[27rem]:row-span-1 @min-[27rem]:justify-self-center">
              {option.preview}
            </span>
            <span className={`col-start-2 text-xs @min-[27rem]:col-span-2 ${MUTED}`}>{option.hint}</span>
          </label>
        ))}
      </div>
      {value === "footnotes" && (
        <TranslationControls translation={translation} onTranslationChange={onTranslationChange} />
      )}
    </fieldset>
  );
}

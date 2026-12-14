import { useId } from "react";
import type { Layout } from "../state/project";
import { FOCUS, MUTED } from "./ui";

interface LayoutPickerProps {
  value: Layout;
  onChange: (layout: Layout) => void;
}

const LINE = "h-1.5 rounded-full bg-slate-400 dark:bg-slate-500";
const ACCENT = "h-1.5 rounded-full bg-indigo-500";

function VerticalPreview() {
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

export function LayoutPicker({ value, onChange }: LayoutPickerProps) {
  const name = useId();
  const options = [
    {
      layout: "vertical" as const,
      label: "One after the other",
      hint: "Each sentence, then its translation underneath. Works well on small screens.",
      preview: <VerticalPreview />,
    },
    {
      layout: "side-by-side" as const,
      label: "Side by side",
      hint: "Two columns. Best on larger screens and tablets.",
      preview: <SideBySidePreview />,
    },
  ];
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">Layout</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {options.map((option) => (
          <label
            key={option.layout}
            className={`flex cursor-pointer gap-3 rounded-lg border p-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo-500 ${value === option.layout ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40" : "border-slate-300 dark:border-slate-700"}`}
          >
            <input
              type="radio"
              name={name}
              value={option.layout}
              checked={value === option.layout}
              onChange={() => onChange(option.layout)}
              className={`mt-1 h-4 w-4 shrink-0 ${FOCUS}`}
            />
            <span className="space-y-2">
              <span className="block text-sm font-medium">{option.label}</span>
              {option.preview}
              <span className={`block text-xs ${MUTED}`}>{option.hint}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

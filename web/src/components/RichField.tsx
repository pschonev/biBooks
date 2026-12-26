import {
  Asterisk,
  Bold,
  CaseUpper,
  Italic,
  Strikethrough,
  Subscript,
  Superscript,
  Underline,
} from "lucide-react";
import { type KeyboardEvent, type RefObject, useState } from "react";
import { type FormatKind, isFormatted, toCodePoint, toggleFormat } from "../state/format";
import { editMarks } from "../state/marks";
import type { RichText } from "../state/project";
import { FOCUS, INPUT } from "./ui";

interface RichFieldProps {
  id: string;
  field: RefObject<HTMLTextAreaElement | null>;
  value: RichText;
  rows: number;
  onChange: (value: RichText) => void;
  onSave: () => void;
  onCancel: () => void;
  onAddNote?: (position: number) => void;
}

const FORMATS: readonly [FormatKind, string, typeof Bold][] = [
  ["i", "Italic", Italic],
  ["b", "Bold", Bold],
  ["u", "Underline", Underline],
  ["s", "Strikethrough", Strikethrough],
  ["sc", "Small caps", CaseUpper],
  ["sup", "Superscript", Superscript],
  ["sub", "Subscript", Subscript],
];
const SHORTCUTS: Readonly<Record<string, FormatKind>> = { i: "i", b: "b", u: "u" };
const TOOL = `inline-flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;
const TOOL_OFF =
  "border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800";
const TOOL_ON = "border-indigo-600 bg-indigo-600 text-screen";
const ICON = "h-3.5 w-3.5";

export function RichField({
  id,
  field,
  value,
  rows,
  onChange,
  onSave,
  onCancel,
  onAddNote,
}: RichFieldProps) {
  const [range, setRange] = useState<[start: number, end: number]>([0, 0]);
  const start = toCodePoint(value.text, range[0]);
  const end = toCodePoint(value.text, range[1]);

  const readRange = (element: HTMLTextAreaElement) =>
    setRange([element.selectionStart, element.selectionEnd]);
  const toggle = (kind: FormatKind) =>
    onChange({ ...value, marks: toggleFormat(value.marks, kind, start, end) });

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation();
    const command = (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
    const kind = command ? SHORTCUTS[event.key.toLowerCase()] : undefined;
    if (kind !== undefined) {
      event.preventDefault();
      toggle(kind);
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      onSave();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    }
  };

  return (
    <div className="space-y-1.5">
      <div role="toolbar" aria-label="Format selected text" className="flex flex-wrap gap-1">
        {FORMATS.map(([kind, label, Icon]) => {
          const on = isFormatted(value.marks, kind, start, end);
          return (
            <button
              key={kind}
              type="button"
              aria-label={label}
              aria-pressed={on}
              title={start === end ? `${label}: select some text first` : label}
              disabled={start === end}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => toggle(kind)}
              className={`${TOOL} ${on ? TOOL_ON : TOOL_OFF}`}
            >
              <Icon className={ICON} aria-hidden="true" />
            </button>
          );
        })}
        {onAddNote !== undefined && (
          <button
            type="button"
            title="Add a footnote at the cursor"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() =>
              onAddNote(toCodePoint(value.text, field.current?.selectionEnd ?? range[1]))
            }
            className={`${TOOL} ${TOOL_OFF}`}
          >
            <Asterisk className={ICON} aria-hidden="true" />
            Add footnote
          </button>
        )}
      </div>
      <textarea
        id={id}
        ref={field}
        rows={rows}
        value={value.text}
        onChange={(event) => {
          const text = event.target.value;
          onChange({ text, marks: editMarks(value.marks, value.text, text) });
          readRange(event.target);
        }}
        onSelect={(event) => readRange(event.currentTarget)}
        onKeyDown={onKeyDown}
        className={INPUT}
      />
    </div>
  );
}

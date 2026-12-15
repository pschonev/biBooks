import { type KeyboardEvent, useId, useState } from "react";
import { languageLabel, searchLanguages } from "../languages";
import { INPUT } from "./ui";

interface LanguagePickerProps {
  label: string;
  value: string;
  onChange: (code: string) => void;
}

export function LanguagePicker({ label, value, onChange }: LanguagePickerProps) {
  const id = useId();
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const matches = searchLanguages(query);
  const active = Math.min(highlight, Math.max(matches.length - 1, 0));

  const choose = (code: string) => {
    onChange(code);
    setOpen(false);
    setQuery("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setHighlight(Math.min(active + 1, matches.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight(Math.max(active - 1, 0));
    } else if (event.key === "Enter" && open && matches[active] !== undefined) {
      event.preventDefault();
      choose(matches[active].code);
    } else if (event.key === "Escape") {
      setOpen(false);
      setQuery("");
    }
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && matches.length > 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        placeholder="Type to search, for example German"
        value={open ? query : value === "" ? "" : languageLabel(value)}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setQuery("");
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setHighlight(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className={INPUT}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-slate-300 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {matches.length === 0 && (
            <li className="px-3 py-2 text-sm text-slate-600 dark:text-slate-400">
              No language found
            </li>
          )}
          {matches.map((language, index) => (
            <li
              key={language.code}
              id={`${id}-${index}`}
              role="option"
              aria-selected={language.code === value}
              onMouseDown={(event) => {
                event.preventDefault();
                choose(language.code);
              }}
              onMouseEnter={() => setHighlight(index)}
              className={`cursor-pointer px-3 py-2 text-sm ${index === active ? "bg-indigo-100 shadow-[inset_3px_0_0_var(--color-indigo-600)]" : ""} ${language.code === value ? "font-semibold underline decoration-1 underline-offset-4" : ""}`}
            >
              {language.name} <span className="text-slate-600 dark:text-slate-400">({language.code})</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

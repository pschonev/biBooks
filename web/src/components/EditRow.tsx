import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type LineDraft,
  joinParagraphs,
  newNoteId,
  noteIds,
  splitParagraphs,
} from "../state/format";
import type { Mark, Notes, RichText } from "../state/project";
import { FormattedText } from "./FormattedText";
import { RichField } from "./RichField";
import { BUTTON_SMALL, MUTED } from "./ui";

interface EditRowProps {
  index: number;
  text: string;
  marks: Mark[];
  notes: Notes;
  onSave: (draft: LineDraft) => void;
  onCancel: () => void;
  onSplit: (draft: LineDraft, cursor: number) => void;
}

interface NoteFieldProps {
  id: string;
  number: number;
  value: RichText;
  focused: boolean;
  onChange: (value: RichText) => void;
  onRemove: () => void;
  onSave: () => void;
  onCancel: () => void;
}

function NoteField({
  id,
  number,
  value,
  focused,
  onChange,
  onRemove,
  onSave,
  onCancel,
}: NoteFieldProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focused) field.current?.focus();
  }, [focused]);
  return (
    <div className="space-y-1.5 border-l-2 border-indigo-600 pl-3">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium">
          Footnote {number}
        </label>
        <button type="button" onClick={onRemove} className={BUTTON_SMALL}>
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          Remove
        </button>
      </div>
      <RichField
        id={id}
        field={field}
        value={value}
        rows={2}
        onChange={onChange}
        onSave={onSave}
        onCancel={onCancel}
      />
    </div>
  );
}

export function EditRow({
  index,
  text,
  marks,
  notes,
  onSave,
  onCancel,
  onSplit,
}: EditRowProps) {
  const [line, setLine] = useState<RichText>({ text, marks });
  const [bodies, setBodies] = useState<Record<string, RichText>>(() =>
    Object.fromEntries(noteIds(marks).map((id) => [id, joinParagraphs(notes[id] ?? [])])),
  );
  const [added, setAdded] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus(), []);

  const used = noteIds(line.marks);
  const paragraphs = Object.fromEntries(
    used.map((id) => [id, splitParagraphs(bodies[id])]),
  );
  const draft: LineDraft = { ...line, notes: paragraphs };
  const save = () => onSave(draft);

  const addNote = (position: number) => {
    const id = newNoteId(notes, paragraphs, bodiesAsNotes(bodies));
    setBodies({ ...bodies, [id]: { text: "", marks: [] } });
    setLine({ ...line, marks: [...line.marks, ["note", position, position, id]] });
    setAdded(id);
  };

  return (
    <div className="space-y-3 border-b border-slate-100 bg-indigo-50 px-3 py-2 dark:border-slate-900">
      <div className="space-y-2">
        <label htmlFor={`edit-line-${index}`} className="text-xs font-medium">
          Editing line {index + 1}. Press Enter to save or Esc to cancel.
        </label>
        <RichField
          id={`edit-line-${index}`}
          field={field}
          value={line}
          rows={3}
          onChange={setLine}
          onSave={save}
          onCancel={onCancel}
          onAddNote={addNote}
        />
      </div>
      {line.marks.some(([kind]) => kind !== "p") && (
        <p className="break-words text-sm">
          <span className={`mr-2 text-xs ${MUTED}`}>Looks like:</span>
          <FormattedText text={line.text} marks={line.marks} notes={paragraphs} />
        </p>
      )}
      {used.map((id, i) => (
        <NoteField
          key={id}
          id={`edit-line-${index}-note-${id}`}
          number={i + 1}
          value={bodies[id]}
          focused={added === id}
          onChange={(value) => setBodies({ ...bodies, [id]: value })}
          onRemove={() => {
            setLine({ ...line, marks: line.marks.filter(([, , , note]) => note !== id) });
            field.current?.focus();
          }}
          onSave={save}
          onCancel={onCancel}
        />
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} className={BUTTON_SMALL}>
          Save
        </button>
        <button type="button" onClick={onCancel} className={BUTTON_SMALL}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => onSplit(draft, field.current?.selectionStart ?? 0)}
          className={BUTTON_SMALL}
        >
          Split here
        </button>
      </div>
    </div>
  );
}

function bodiesAsNotes(bodies: Record<string, RichText>): Notes {
  return Object.fromEntries(Object.entries(bodies).map(([id, body]) => [id, [body]]));
}

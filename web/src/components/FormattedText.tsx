import type { ReactNode } from "react";
import { noteIds, segmentsOf } from "../state/format";
import type { Mark, MarkKind, Notes } from "../state/project";
import { FOCUS } from "./ui";

interface FormattedTextProps {
  text: string;
  marks: readonly Mark[];
  notes?: Notes;
  onNote?: (note: string) => void;
}

const STYLES: Partial<Record<MarkKind, string>> = {
  b: "font-bold",
  i: "italic",
  u: "underline",
  s: "line-through",
  sc: "[font-variant:small-caps]",
  sup: "align-super text-[0.75em]",
  sub: "align-sub text-[0.75em]",
};
const NOTE = "align-super text-[0.7em] font-semibold text-indigo-700 dark:text-indigo-300";

function styleOf(kinds: ReadonlySet<MarkKind>): string {
  const both = kinds.has("u") && kinds.has("s");
  const names = [...kinds].flatMap((kind) => STYLES[kind] ?? []);
  return both ? `${names.join(" ")} [text-decoration-line:underline_line-through]` : names.join(" ");
}

export function FormattedText({ text, marks, notes = {}, onNote }: FormattedTextProps) {
  if (marks.length === 0) return <>{text}</>;
  const numbers = noteIds(marks);

  const point = (mark: Mark, key: string): ReactNode => {
    const [kind, , , note] = mark;
    if (kind === "br" || note === null) return <br key={key} />;
    const number = numbers.indexOf(note) + 1;
    const body = (notes[note] ?? []).map((p) => p.text).join("\n");
    return onNote === undefined ? (
      <span key={key} title={body} className={NOTE}>
        {number}
      </span>
    ) : (
      <button
        key={key}
        type="button"
        title={body}
        aria-label={`Footnote ${number}`}
        onClick={(event) => {
          event.stopPropagation();
          onNote(note);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        className={`${NOTE} cursor-pointer px-0.5 hover:underline ${FOCUS}`}
      >
        {number}
      </button>
    );
  };

  return (
    <>
      {segmentsOf(text, marks).map((segment) => (
        <span key={segment.start}>
          {segment.points.map((mark, i) => point(mark, `${segment.start}-${i}`))}
          <span className={styleOf(segment.kinds)}>{segment.text}</span>
        </span>
      ))}
    </>
  );
}

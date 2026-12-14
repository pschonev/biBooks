const PREVIEW_LIMIT = 200;

interface SentencePreviewProps {
  sentences: string[];
}

export function SentencePreview({ sentences }: SentencePreviewProps) {
  const shown = sentences.slice(0, PREVIEW_LIMIT);
  return (
    <div>
      <p className="mb-1 text-xs text-slate-500">
        {sentences.length.toLocaleString()} sentences
        {sentences.length > PREVIEW_LIMIT && `, showing the first ${PREVIEW_LIMIT}`}
      </p>
      <ol className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 text-sm dark:border-slate-800">
        {shown.map((sentence, i) => (
          <li
            key={i}
            className="flex gap-3 border-b border-slate-100 px-3 py-1 last:border-b-0 dark:border-slate-900"
          >
            <span className="w-10 shrink-0 text-right tabular-nums text-slate-400">
              {i}
            </span>
            <span className="break-words">{sentence}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

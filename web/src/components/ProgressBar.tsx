interface ProgressBarProps {
  label: string;
  fraction: number | null;
  note?: string;
}

export function ProgressBar({ label, fraction, note }: ProgressBarProps) {
  const percent =
    fraction === null ? null : Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between gap-3 text-sm">
        <span>{label}</span>
        {percent !== null && (
          <span className="tabular-nums text-slate-600 dark:text-slate-400">
            {percent}%
          </span>
        )}
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        className="relative h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
      >
        {percent === null ? (
          <div className="absolute inset-y-0 left-0 w-1/3 animate-indeterminate rounded-full bg-indigo-500 motion-reduce:animate-none" />
        ) : (
          <div
            className="h-full bg-indigo-500 transition-[width] duration-300"
            style={{ width: `${percent}%` }}
          />
        )}
      </div>
      {note !== undefined && note !== "" && (
        <p
          aria-live="polite"
          className="text-xs text-slate-600 dark:text-slate-400"
        >
          {note}
        </p>
      )}
    </div>
  );
}

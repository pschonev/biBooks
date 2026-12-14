import { Clock } from "lucide-react";
import type { AutosaveRecord } from "../state/autosave";
import { relativeTime } from "../state/view";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "./ui";

interface ResumeBannerProps {
  record: AutosaveRecord;
  onContinue: () => void;
  onStartFresh: () => void;
}

export function ResumeBanner({ record, onContinue, onStartFresh }: ResumeBannerProps) {
  return (
    <section
      aria-label="Continue where you left off"
      className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-indigo-300 bg-indigo-50 p-4 dark:border-indigo-900 dark:bg-indigo-950/40"
    >
      <Clock className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm">
        <strong>Continue where you left off?</strong>{" "}
        <span className="break-words">
          {record.title}, saved {relativeTime(record.savedAt, Date.now())}
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onContinue} className={BUTTON_PRIMARY}>
          Continue
        </button>
        <button type="button" onClick={onStartFresh} className={BUTTON_SECONDARY}>
          Start fresh
        </button>
      </div>
    </section>
  );
}

import { RefreshCw } from "lucide-react";
import type { Progress } from "../engine/protocol";
import { friendlyError } from "../state/errors";
import { LogoMark } from "./Logo";
import { ProgressBar } from "./ProgressBar";
import { BUTTON_PRIMARY } from "./ui";

interface BootScreenProps {
  progress: Progress;
  error: string | null;
  onRetry: () => void;
}

export function BootScreen({ progress, error, onRetry }: BootScreenProps) {
  return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center gap-6 p-6">
      <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">
        <LogoMark className="h-[1.35em] w-auto" />
        biBooks
      </h1>
      <div className="w-full max-w-md space-y-4">
        {error === null ? (
          <>
            <ProgressBar label={progress.detail} fraction={progress.fraction} />
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Getting ready. The first visit downloads the reading engine (about
              30 MB). Later visits start much faster.
            </p>
          </>
        ) : (
          <div role="alert" className="space-y-3 text-center">
            <p className="text-sm font-medium">Loading failed.</p>
            <p className="break-words text-xs text-rose-700 dark:text-rose-400">
              {friendlyError(error)}
            </p>
            <button type="button" onClick={onRetry} className={BUTTON_PRIMARY}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try again
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

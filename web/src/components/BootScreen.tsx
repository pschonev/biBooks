import { RefreshCw } from "lucide-react";
import type { Progress } from "../engine/protocol";
import { ProgressBar } from "./ProgressBar";

interface BootScreenProps {
  progress: Progress;
  error: string | null;
  onRetry: () => void;
}

export function BootScreen({ progress, error, onRetry }: BootScreenProps) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 p-6">
      <h1 className="text-3xl font-semibold tracking-tight">biBooks</h1>
      <div className="w-full max-w-md space-y-4">
        {error === null ? (
          <>
            <ProgressBar label={progress.label} percent={progress.percent} />
            <p className="text-xs text-slate-500">
              The first visit downloads the Python runtime (about 30 MB). Later
              visits load it from the browser cache.
            </p>
          </>
        ) : (
          <div role="alert" className="space-y-3 text-center">
            <p className="text-sm font-medium">Loading failed.</p>
            <p className="break-words text-xs text-rose-600 dark:text-rose-400">
              {error}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
            >
              <RefreshCw className="h-4 w-4" />
              Try again
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

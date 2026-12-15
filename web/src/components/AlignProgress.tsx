import { Check } from "lucide-react";
import { useRef } from "react";
import type { Progress } from "../engine/protocol";
import { formatClock } from "../state/estimate";
import { STAGES, alignView, stageIndex } from "../state/stages";
import { ProgressBar } from "./ProgressBar";
import { MUTED } from "./ui";

interface AlignProgressProps {
  progress: Progress;
  elapsedSeconds: number;
  finished: boolean;
}

export function AlignProgress({ progress, elapsedSeconds, finished }: AlignProgressProps) {
  const view = alignView(progress, finished);
  const current = stageIndex(view.stage);
  const peak = useRef(0);
  peak.current = Math.max(peak.current, view.overall);
  return (
    <div className="space-y-3" role="status">
      <ProgressBar label={view.label} fraction={peak.current} note={view.note} />
      <ol className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {STAGES.map((stage, index) => (
          <li
            key={stage.id}
            aria-current={index === current ? "step" : undefined}
            className={`flex items-center gap-1 ${index === current ? "font-semibold" : MUTED}`}
          >
            {index < current && <Check className="h-3 w-3" aria-hidden="true" />}
            {stage.label}
          </li>
        ))}
      </ol>
      <p className={`text-xs ${MUTED}`}>Time elapsed: {formatClock(elapsedSeconds)}</p>
    </div>
  );
}

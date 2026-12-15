import { Cpu, Download, Gauge } from "lucide-react";
import { type ReactNode, useRef } from "react";
import type { Engine } from "../engine/useEngine";
import type { AchievedRate, Device, SpeedResult } from "../engine/protocol";
import {
  isModelReady,
  modelText,
  runtimeText,
  speedText,
} from "../state/engineView";
import type { Jobs } from "../useJobs";
import { ProgressBar } from "./ProgressBar";
import { BUTTON_SMALL, CARD, MUTED } from "./ui";

interface EnginePanelProps {
  engine: Engine;
  jobs: Jobs;
  speed: SpeedResult | null;
  device: Device;
  achieved: AchievedRate | null;
  expanded: boolean;
}

interface RowProps {
  label: string;
  value: string;
  action?: ReactNode;
}

function Row({ label, value, action }: RowProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
      <div>
        <dt className="text-sm font-medium">{label}</dt>
        <dd className={`text-sm ${MUTED}`}>{value}</dd>
      </div>
      {action}
    </div>
  );
}

function JobBar({ label, fraction }: { label: string; fraction: number }) {
  const peak = useRef(0);
  peak.current = Math.max(peak.current, fraction);
  return <ProgressBar label={label} fraction={peak.current} />;
}

function summary(
  engine: Engine,
  jobs: Jobs,
  speed: SpeedResult | null,
  device: Device,
  achieved: AchievedRate | null,
) {
  const parts = [
    `Reading engine: ${runtimeText(engine.ready, engine.error, engine.progress).toLowerCase()}`,
    `Language model: ${isModelReady(engine.status) ? "ready" : "not downloaded"}`,
    `Speed: ${speedText(jobs.job, speed, device, achieved).toLowerCase()}`,
  ];
  return parts.join(" · ");
}

export function EnginePanel({
  engine,
  jobs,
  speed,
  device,
  achieved,
  expanded,
}: EnginePanelProps) {
  if (!expanded) {
    return (
      <p className={`text-xs ${MUTED}`}>{summary(engine, jobs, speed, device, achieved)}</p>
    );
  }
  const busy = jobs.job !== "idle";
  const modelReady = isModelReady(engine.status);
  const progress = engine.progress;
  return (
    <section aria-labelledby="engine-title" className={CARD}>
      <h2 id="engine-title" className="flex items-center gap-2 text-base font-semibold">
        <Cpu className="h-4 w-4" aria-hidden="true" />
        Your computer
      </h2>
      <dl className="mt-1 divide-y divide-slate-200 dark:divide-slate-800">
        <Row
          label="Reading engine"
          value={runtimeText(engine.ready, engine.error, progress)}
        />
        <Row
          label="Language model"
          value={modelText(engine.status, jobs.job, progress)}
          action={
            <button
              type="button"
              disabled={busy || modelReady || !engine.ready}
              onClick={jobs.downloadModel}
              className={BUTTON_SMALL}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {jobs.job === "model" ? "Downloading…" : "Download language model"}
            </button>
          }
        />
        <Row
          label="Speed"
          value={speedText(jobs.job, speed, device, achieved)}
          action={
            <button
              type="button"
              disabled={busy || !engine.ready}
              onClick={jobs.testSpeed}
              className={BUTTON_SMALL}
            >
              <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
              {jobs.job === "speed" ? "Testing…" : "Test this device's speed"}
            </button>
          }
        />
      </dl>
      {jobs.job === "speed" && (
        <div className="mt-3">
          <JobBar
            label={progress.detail || "Testing"}
            fraction={progress.kind === "speed" ? (progress.fraction ?? 0) : 0}
          />
        </div>
      )}
      {jobs.job === "model" && (
        <div className="mt-3">
          <JobBar
            label="Downloading the language model"
            fraction={progress.kind === "model" ? (progress.fraction ?? 0) : 0}
          />
        </div>
      )}
      {jobs.error !== null && jobs.job === "idle" && (
        <p role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-400">
          {jobs.error}
        </p>
      )}
      <p className={`mt-2 text-xs ${MUTED}`}>
        Both buttons are optional. Matching downloads the language model for you
        the first time.
      </p>
    </section>
  );
}

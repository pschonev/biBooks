import { CircleCheck, OctagonAlert, TriangleAlert } from "lucide-react";
import {
  type QualityReport,
  type Verdict,
  describeQuality,
  verdictAdvice,
  verdictOf,
  verdictText,
} from "../state/quality";
import { CARD, MUTED } from "./ui";

interface QualityCardProps {
  report: QualityReport;
}

const ICON = "h-6 w-6 shrink-0";

function VerdictIcon({ verdict }: { verdict: Verdict }) {
  if (verdict === "good") {
    return <CircleCheck className={`${ICON} text-emerald-600 dark:text-emerald-400`} aria-hidden="true" />;
  }
  if (verdict === "check") {
    return <TriangleAlert className={`${ICON} text-amber-700 dark:text-amber-400`} aria-hidden="true" />;
  }
  return <OctagonAlert className={`${ICON} text-rose-600 dark:text-rose-400`} aria-hidden="true" />;
}

function frame(verdict: Verdict): string {
  if (verdict === "good") return "border-emerald-300 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30";
  if (verdict === "check") return "border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30";
  return "border-rose-300 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30";
}

export function QualityCard({ report }: QualityCardProps) {
  const verdict = verdictOf(report);
  const [runLength, runStart] = report.longestUnmatchedRun;
  return (
    <section
      aria-labelledby="quality-title"
      className={`${CARD} flex gap-3 ${frame(verdict)}`}
    >
      <VerdictIcon verdict={verdict} />
      <div className="min-w-0 space-y-2">
        <h2 id="quality-title" className="text-lg font-semibold">
          {verdictText(verdict)}
        </h2>
        <p role="status" className="text-sm">
          {describeQuality(report)}
        </p>
        <p className={`text-sm ${MUTED}`}>{verdictAdvice(verdict)}</p>
        <details className="text-sm">
          <summary className={`cursor-pointer ${MUTED}`}>Advanced</summary>
          <dl className={`mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs ${MUTED}`}>
            <dt>Typical match score</dt>
            <dd className="tabular-nums">{report.medianScore.toFixed(3)} (lower is better)</dd>
            <dt>Weak match score (worst 10%)</dt>
            <dd className="tabular-nums">{report.p90Score.toFixed(3)}</dd>
            <dt>Longest run without partners</dt>
            <dd className="tabular-nums">
              {runLength === 0 ? "none" : `${runLength} pairs, from pair ${runStart + 1}`}
            </dd>
          </dl>
          {report.warnings.length > 0 && (
            <ul className={`mt-2 list-disc space-y-1 pl-5 text-xs ${MUTED}`}>
              {report.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
        </details>
      </div>
    </section>
  );
}

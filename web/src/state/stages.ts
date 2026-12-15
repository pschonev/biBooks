import type { Progress } from "../engine/protocol";
import { megabytes } from "./engineView";
import { formatDuration } from "./estimate";

export type StageId = "prepare" | "model" | "embed" | "match" | "done";

export interface StageInfo {
  id: Exclude<StageId, "done">;
  label: string;
}

export const STAGES: readonly StageInfo[] = [
  { id: "prepare", label: "Preparing" },
  { id: "model", label: "Loading language model" },
  { id: "embed", label: "Analysing sentences" },
  { id: "match", label: "Matching sentences" },
];

export interface AlignView {
  stage: StageId;
  label: string;
  overall: number;
  note: string;
}

const PREPARE_WEIGHT = 0;
const MODEL_WEIGHT = 0.12;
const EMBED_WEIGHT = 0.8;
const MODEL_START = PREPARE_WEIGHT;
const EMBED_START = MODEL_START + MODEL_WEIGHT;
const MATCH_START = EMBED_START + EMBED_WEIGHT;

const PREPARING: AlignView = {
  stage: "prepare",
  label: "Preparing",
  overall: 0,
  note: "Splitting your texts into passages to compare.",
};
const MATCHING: AlignView = {
  stage: "match",
  label: "Matching sentences",
  overall: MATCH_START,
  note: "Almost there. This can take a little while for a whole book.",
};
const FINISHED: AlignView = {
  stage: "done",
  label: "Done",
  overall: 1,
  note: "",
};

function scaled(start: number, weight: number, fraction: number | null): number {
  return start + weight * (fraction ?? 0);
}

function modelView(progress: Progress): AlignView {
  const downloading = progress.total > 0;
  return {
    stage: "model",
    label: downloading ? "Downloading language model" : "Loading language model",
    overall: scaled(MODEL_START, MODEL_WEIGHT, progress.fraction),
    note: downloading
      ? `${megabytes(progress.done)} of ${megabytes(progress.total)} MB. This only happens once.`
      : "Getting the language model ready.",
  };
}

function embedView(progress: Progress): AlignView {
  const count = `${progress.done.toLocaleString()} of ${progress.total.toLocaleString()}`;
  const left =
    progress.etaSeconds === null
      ? ""
      : `, ${formatDuration(progress.etaSeconds)} left`;
  return {
    stage: "embed",
    label: "Analysing sentences",
    overall: scaled(EMBED_START, EMBED_WEIGHT, progress.fraction),
    note: `${count}${left}`,
  };
}

export function alignView(progress: Progress, finished: boolean): AlignView {
  if (finished) return FINISHED;
  switch (progress.kind) {
    case "model":
      return modelView(progress);
    case "embed":
      return embedView(progress);
    case "match":
      return MATCHING;
    default:
      return PREPARING;
  }
}

export function stageIndex(stage: StageId): number {
  return stage === "done"
    ? STAGES.length
    : STAGES.findIndex((info) => info.id === stage);
}

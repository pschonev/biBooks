import type {
  AchievedRate,
  Device,
  EngineStatus,
  Progress,
  SpeedResult,
} from "../engine/protocol";
import { describeSpeed } from "./estimate";

export type Job = "idle" | "model" | "speed" | "align";

export const MODEL_SIZE_MB = 135;
const BYTES_PER_MB = 1e6;
const PERCENT = 100;

export function megabytes(bytes: number): string {
  return Math.round(bytes / BYTES_PER_MB).toLocaleString();
}

export function percentText(fraction: number | null): string {
  return fraction === null ? "" : `${Math.round(fraction * PERCENT)}%`;
}

export function runtimeText(
  ready: boolean,
  error: string | null,
  progress: Progress,
): string {
  if (error !== null) return "Could not start";
  if (ready) return "Ready";
  const percent = percentText(progress.fraction);
  return percent === "" ? "Loading…" : `Loading… ${percent}`;
}

export function modelText(
  status: EngineStatus | null,
  job: Job,
  progress: Progress,
): string {
  if (job === "model" || (job === "speed" && progress.kind === "model")) {
    return progress.kind === "model" && progress.total > 0
      ? `Downloading ${megabytes(progress.done)} of ${megabytes(progress.total)} MB`
      : "Loading…";
  }
  if (status?.modelCached === true || status?.modelDevice != null) {
    return "Ready (saved on this device)";
  }
  return `Not downloaded yet (${MODEL_SIZE_MB} MB)`;
}

export function speedText(
  job: Job,
  speed: SpeedResult | null,
  device: Device,
  achieved: AchievedRate | null = null,
): string {
  if (job === "speed") return "Measuring…";
  return describeSpeed(speed, device, achieved) ?? "Not measured yet";
}

export function isModelReady(status: EngineStatus | null): boolean {
  return status?.modelCached === true || status?.modelDevice != null;
}

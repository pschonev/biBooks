import type {
  AchievedRate,
  Device,
  DeviceSpeed,
  EmbeddingDevice,
  SpeedRecord,
  SpeedResult,
} from "../engine/protocol";
import { predictSeconds, speedRate } from "../engine/sampling";
import { autoDevice } from "./app";

export const README_INSTALL_URL = "https://github.com/pschonev/biBooks#install";
export const REPOSITORY_URL = "https://github.com/pschonev/biBooks";
export const HINT_THRESHOLD_SECONDS = 10 * 60;

const SINGLE_THREAD_RATE = 8;
const MULTI_THREAD_RATE = 40;
const COMMAND_LINE_RATE = 190;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const SHORT_WAIT_SECONDS = 45;
const MINUTES_ONLY_LIMIT = 90;

export type EstimateBasis = "run" | "test" | "sample" | "guess";

export interface TimeEstimate {
  seconds: number;
  basis: EstimateBasis;
}

export function effectiveDevice(
  device: Device,
  speed: SpeedResult | null,
): EmbeddingDevice {
  return device === "auto" ? autoDevice(speed) : device;
}

function deviceSpeed(
  speed: SpeedResult | null,
  device: EmbeddingDevice,
): DeviceSpeed | null {
  if (speed === null) return null;
  return device === "webgpu" ? speed.webgpu : speed.wasm;
}

export function measuredOnTexts(
  speed: SpeedRecord | null,
  device: EmbeddingDevice,
  passages: number,
): boolean {
  const tested = deviceSpeed(speed, device);
  return speed?.origin === "texts" && tested?.passages === passages;
}

export function estimateSeconds(
  passages: number,
  speed: SpeedRecord | null,
  device: Device,
  threads: number,
  achieved: AchievedRate | null = null,
): TimeEstimate {
  const chosen = effectiveDevice(device, speed);
  if (achieved !== null && achieved.device === chosen) {
    return { seconds: passages / achieved.rate, basis: "run" };
  }
  const tested = deviceSpeed(speed, chosen);
  if (tested !== null) {
    return {
      seconds: predictSeconds(tested.timings, passages),
      basis: measuredOnTexts(speed, chosen, passages) ? "test" : "sample",
    };
  }
  const rate = threads > 1 ? MULTI_THREAD_RATE : SINGLE_THREAD_RATE;
  return { seconds: passages / rate, basis: "guess" };
}

export function basisText(basis: EstimateBasis): string {
  if (basis === "run") return " (based on your last run)";
  if (basis === "test") return " (based on your speed test)";
  if (basis === "sample") return " (based on a speed test with sample text)";
  return " (a rough guess)";
}

export function commandLineSeconds(passages: number): number {
  return passages / COMMAND_LINE_RATE;
}

export function showsCommandLineHint(estimate: TimeEstimate): boolean {
  return estimate.seconds > HINT_THRESHOLD_SECONDS;
}

export function formatDuration(totalSeconds: number): string {
  if (totalSeconds < SHORT_WAIT_SECONDS) return "less than a minute";
  const minutes = Math.max(1, Math.round(totalSeconds / SECONDS_PER_MINUTE));
  if (minutes === 1) return "about 1 minute";
  if (minutes < MINUTES_ONLY_LIMIT) return `about ${minutes} minutes`;
  const hours = Math.round((minutes / MINUTES_PER_HOUR) * 2) / 2;
  return `about ${hours} hours`;
}

export function formatClock(totalSeconds: number): string {
  const whole = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(whole / SECONDS_PER_MINUTE);
  const seconds = whole % SECONDS_PER_MINUTE;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function formatRate(rate: number): string {
  return rate >= 10 ? Math.round(rate).toString() : rate.toFixed(1);
}

export function describeSpeed(
  speed: SpeedResult | null,
  device: Device,
  achieved: AchievedRate | null = null,
): string | null {
  const chosen = effectiveDevice(device, speed);
  const threads = speed?.threads ?? 1;
  const where =
    chosen === "webgpu"
      ? "using the graphics card"
      : `using ${threads} processor ${threads === 1 ? "core" : "cores"}`;
  if (achieved !== null && achieved.device === chosen) {
    return `about ${formatRate(achieved.rate)} sentences per second, ${where} (last run)`;
  }
  const tested = deviceSpeed(speed, chosen);
  if (tested === null) return null;
  return `about ${formatRate(speedRate(tested))} sentences per second, ${where}`;
}

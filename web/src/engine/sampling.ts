import type {
  AchievedRate,
  AlignOutput,
  BatchTiming,
  DeviceSpeed,
  SpeedSamples,
} from "./protocol";

export const EMBED_BATCH_SIZE = 64;
export const SPEED_BATCH_COUNT = 4;

const PASSAGE_OVERHEAD = 16;
const MIDDLE = 0.5;

interface Point {
  x: number;
  y: number;
}

export function lengthOrder(texts: readonly string[]): number[] {
  return texts.map((_, i) => i).sort((a, b) => texts[a].length - texts[b].length);
}

export function passageCost(text: string): number {
  return text.length + PASSAGE_OVERHEAD;
}

export function sampleBatchIndices(fullBatches: number, wanted: number): number[] {
  if (fullBatches <= wanted) return Array.from({ length: fullBatches }, (_, i) => i);
  return Array.from({ length: wanted }, (_, j) =>
    Math.floor(((2 * j + 1) * fullBatches) / (2 * wanted)),
  );
}

export function speedSamples(
  texts: readonly string[],
  batchSize: number = EMBED_BATCH_SIZE,
  wanted: number = SPEED_BATCH_COUNT,
): SpeedSamples {
  const sorted = lengthOrder(texts).map((i) => texts[i]);
  const passages = sorted.length;
  const fullBatches = Math.floor(passages / batchSize);
  if (fullBatches === 0) {
    const samples = passages === 0 ? [] : [{ position: MIDDLE, texts: sorted }];
    return { passages, samples };
  }
  const samples = sampleBatchIndices(fullBatches, wanted).map((batch) => ({
    position: (batch * batchSize + batchSize / 2) / passages,
    texts: sorted.slice(batch * batchSize, (batch + 1) * batchSize),
  }));
  return { passages, samples };
}

function interpolate(points: readonly Point[], x: number): number {
  const first = points[0];
  if (points.length === 1 || x <= first.x) return first.y;
  for (let i = 1; i < points.length; i += 1) {
    const high = points[i];
    if (x <= high.x) {
      const low = points[i - 1];
      return low.y + ((high.y - low.y) * (x - low.x)) / (high.x - low.x);
    }
  }
  const last = points[points.length - 1];
  const before = points[points.length - 2];
  const slope = (last.y - before.y) / (last.x - before.x);
  return Math.max(last.y, last.y + slope * (x - last.x));
}

export function predictSeconds(
  timings: readonly BatchTiming[],
  passages: number,
  batchSize: number = EMBED_BATCH_SIZE,
): number {
  if (timings.length === 0) throw new RangeError("There are no timings to predict from");
  const points = [...timings]
    .sort((a, b) => a.position - b.position)
    .map((t) => ({ x: t.position, y: t.seconds / t.size }));
  const batches = Math.ceil(passages / batchSize);
  let total = 0;
  for (let batch = 0; batch < batches; batch += 1) {
    const size = Math.min(batchSize, passages - batch * batchSize);
    const centre = (batch * batchSize + size / 2) / passages;
    total += size * interpolate(points, centre);
  }
  return total;
}

export function speedRate(speed: DeviceSpeed): number {
  return speed.passages / predictSeconds(speed.timings, speed.passages);
}

export function achievedRate(output: AlignOutput): AchievedRate | null {
  if (output.passages <= 0 || output.embedSeconds <= 0) return null;
  return { device: output.device, rate: output.passages / output.embedSeconds };
}

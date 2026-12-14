import { describe, expect, it } from "vitest";
import type { AlignOutput, BatchTiming } from "./protocol";
import {
  achievedRate,
  predictSeconds,
  sampleBatchIndices,
  speedSamples,
} from "./sampling";

const BATCH = 64;

function mixedTexts(count: number): string[] {
  return Array.from({ length: count }, (_, i) => "x".repeat(1 + ((i * 7919) % count)));
}

function shortest(texts: string[]): number {
  return Math.min(...texts.map((t) => t.length));
}

function longest(texts: string[]): number {
  return Math.max(...texts.map((t) => t.length));
}

describe("speed sampling", () => {
  it("picks four evenly spaced full batches", () => {
    expect(sampleBatchIndices(83, 4)).toEqual([10, 31, 51, 72]);
    expect(sampleBatchIndices(5, 4)).toEqual([0, 1, 3, 4]);
  });

  it("uses every full batch when there are few", () => {
    expect(sampleBatchIndices(3, 4)).toEqual([0, 1, 2]);
    expect(sampleBatchIndices(4, 4)).toEqual([0, 1, 2, 3]);
  });

  it("samples full batches of the length-sorted passages", () => {
    const texts = mixedTexts(BATCH * 20 + 5);
    const { passages, samples } = speedSamples(texts, BATCH, 4);
    expect(passages).toBe(texts.length);
    expect(samples).toHaveLength(4);
    samples.forEach((sample, j) => {
      expect(sample.texts).toHaveLength(BATCH);
      expect(sample.position).toBeCloseTo((2 * j + 1) / 8, 1);
    });
    expect(longest(samples[0].texts)).toBeLessThanOrEqual(shortest(samples[1].texts));
    expect(longest(samples[2].texts)).toBeLessThanOrEqual(shortest(samples[3].texts));
  });

  it("falls back to one short batch for tiny inputs", () => {
    const result = speedSamples(["b", "a", "ccc"], BATCH, 4);
    expect(result.passages).toBe(3);
    expect(result.samples).toEqual([{ position: 0.5, texts: ["b", "a", "ccc"] }]);
    expect(speedSamples([], BATCH, 4)).toEqual({ passages: 0, samples: [] });
  });
});

describe("time prediction", () => {
  const timingsAt = (
    positions: number[],
    perPassage: (position: number) => number,
  ): BatchTiming[] =>
    positions.map((position) => ({
      position,
      size: BATCH,
      seconds: BATCH * perPassage(position),
    }));

  const QUARTERS = [0.125, 0.375, 0.625, 0.875];

  it("scales a constant cost to the whole run", () => {
    const timings = timingsAt(QUARTERS, () => 0.02);
    expect(predictSeconds(timings, BATCH * 83, BATCH)).toBeCloseTo(BATCH * 83 * 0.02);
  });

  it("follows a cost that grows with passage length", () => {
    const cost = (position: number) => 0.01 + 0.05 * position;
    const timings = timingsAt(QUARTERS, cost);
    const batches = 100;
    let truth = 0;
    for (let batch = 0; batch < batches; batch += 1) {
      truth += BATCH * cost((batch + 0.5) / batches);
    }
    const predicted = predictSeconds(timings, BATCH * batches, BATCH);
    expect(Math.abs(predicted - truth) / truth).toBeLessThan(0.03);
  });

  it("predicts a different passage count from the same timings", () => {
    const timings = timingsAt(QUARTERS, () => 0.02);
    expect(predictSeconds(timings, 1000, BATCH)).toBeCloseTo(20);
  });

  it("weights the short last batch by its size", () => {
    const timings: BatchTiming[] = [{ position: 0.5, size: 64, seconds: 6.4 }];
    expect(predictSeconds(timings, 100, BATCH)).toBeCloseTo(10);
  });

  it("uses a single partial measurement as is", () => {
    const timings: BatchTiming[] = [{ position: 0.5, size: 10, seconds: 2 }];
    expect(predictSeconds(timings, 10, BATCH)).toBeCloseTo(2);
  });

  it("refuses to predict without measurements", () => {
    expect(() => predictSeconds([], 100, BATCH)).toThrow(RangeError);
  });
});

describe("achieved rate", () => {
  it("divides passages by embedding seconds", () => {
    const run: AlignOutput = { pairs: [], passages: 640, embedSeconds: 10, device: "wasm" };
    expect(achievedRate(run)).toEqual({ device: "wasm", rate: 64 });
    expect(achievedRate({ ...run, passages: 0 })).toBeNull();
  });
});
